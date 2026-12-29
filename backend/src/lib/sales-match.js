// Pairs the sale lines the shop kept by hand (a spreadsheet without order numbers) with the Shopee orders read
// from the emails: same day, similar title, same volumes and a believable amount.

const DAY = 86400000
const STOP = new Set(['set', 'vol', 'volume', 'ครบเซ็ต', 'ตีพิมพ์', 'ครั้งที่', 'no', 'the', 'of', 'to', 'wa', 'ga', 'ni', 'wo', 'na', 'jp'])

// words and volume numbers of a title, without the shop's own prefix "[มังงะภาษาญี่ปุ่น,สภาพดี]"
export function titleParts(text) {
  let s = String(text ?? '').normalize('NFKC').toLowerCase()
  const bare = s.replace(/^\s*(?:[[(【][^\])】]*[\])】]\s*)+/, '')
  if (bare.trim()) s = bare
  s = s.replace(/เล่ม|จบ/g, ' ')
  const words = new Set()
  const numbers = new Set()
  for (const m of s.matchAll(/(\d{1,3})\s*[-~〜–]\s*(\d{1,3})(?!\d)/g)) {
    const a = Number(m[1]), b = Number(m[2])
    if (b >= a && b - a < 120) for (let i = a; i <= b; i++) numbers.add(i)
  }
  for (const w of s.split(/[^\p{L}\p{M}\p{N}]+/u)) {
    if (/^\d+$/.test(w)) numbers.add(Number(w))
    else if (w.length > 1 && !STOP.has(w)) words.add(w)
  }
  return { words, numbers }
}

const weight = (words) => [...words].reduce((s, w) => s + Math.min(w.length, 12), 0)
const share = (part, whole) => {
  const all = weight(part)
  return all ? weight(new Set([...part].filter((w) => whole.has(w)))) / all : 0
}
// how much of the shorter title is found in the longer one, 0-1
const wordScore = (a, b) => (weight(a) <= weight(b) ? share(a, b) : share(b, a))

function numberScore(a, b) {
  if (!a.size || !b.size) return 0.5
  const [small, big] = a.size <= b.size ? [a, b] : [b, a]
  return [...small].filter((n) => big.has(n)).length / small.size
}

// what the shop received is the item total less Shopee's fees, so it sits a little under it
function amountScore(got, subtotal) {
  if (got == null) return 0.5
  if (!subtotal) return 0
  const r = got / subtotal
  if (r >= 0.78 && r <= 1.02) return 1
  return r >= 0.6 && r <= 1.2 ? 0.5 : 0
}

const daysApart = (a, b) => Math.abs(Date.parse(a) - Date.parse(b)) / DAY
const unitsOf = (order) => order.items.reduce((s, it) => s + (it.quantity || 0), 0)

// how well the titles and the volumes agree, 0-1 each
function textScore(entry, order) {
  const items = order.parts ??= order.items.map((it) => {
    const name = titleParts(it.name), option = titleParts(it.option)
    return { words: new Set([...name.words, ...option.words]), numbers: option.numbers.size ? option.numbers : name.numbers }
  })
  const lines = entry.parts ??= entry.titles.map(titleParts)
  if (!items.length || !lines.length) return null
  let words = 0, numbers = 0
  for (const l of lines) {
    let best = [0, 0]
    for (const it of items) {
      const w = wordScore(l.words, it.words), n = numberScore(l.numbers, it.numbers)
      if (w * 3 + n > best[0] * 3 + best[1]) best = [w, n]
    }
    words += best[0]
    numbers += best[1]
  }
  return { words: words / lines.length, numbers: numbers / lines.length }
}

// entry: { key, date: 'YYYY-MM-DD', titles: [], units, amount (null = not known) }
// order: { order_sn, date, cancelled, items: [{ name, option, quantity }], subtotal }
export function pairScore(entry, order) {
  const days = daysApart(entry.date, order.date)
  if (!(days <= 10)) return 0
  const text = textScore(entry, order)
  if (!text || text.words < 0.45) return 0
  const amount = amountScore(entry.amount, order.subtotal)
  // the shop sometimes wrote the date it packed or was paid: far dates need everything else to agree
  const volumes = new Set(entry.parts.flatMap((l) => [...l.numbers])).size
  if (days > 3 && (text.words < (days > 5 ? 0.8 : 0.6) || text.numbers < 0.8 || amount < (volumes > 1 ? 0.5 : 1))) return 0
  const size = entry.titles.length === order.items.length || unitsOf(order) === entry.units
  return text.words * 0.5 + text.numbers * 0.15 + amount * 0.2 + (size ? 0.05 : 0) + Math.max(0, 1 - days / 3) * 0.1
    - (order.cancelled ? 0.03 : 0) // cancelled and ordered again the same day: the order that went through wins
}

const MIN = 0.6

// Pairs every entry with the order it most likely came from. → Map entry.key → { order_sn, how }
// how: 'match' (title, volume, day and amount), 'amount' (same day and amount, the title is in another
// language) or 'shared' (one order the shop wrote down as several lines).
export function pairOrders(entries, orders) {
  const near = new Map()
  for (const o of orders) {
    if (!near.has(o.date)) near.set(o.date, [])
    near.get(o.date).push(o)
  }
  const around = (date, span) => {
    const at = Date.parse(date), out = []
    for (let d = -span; d <= span; d++) out.push(...(near.get(new Date(at + d * DAY).toISOString().slice(0, 10)) ?? []))
    return out
  }
  const out = new Map()
  const used = new Map() // order_sn → what the sheet has against it so far
  const take = (e, o, how) => { out.set(e.key, { order_sn: o.order_sn, how }); used.set(o.order_sn, (used.get(o.order_sn) ?? 0) + (e.amount ?? 0)) }

  // 1. the surest pairs first; equal scores (the same card pack sold several times a day) by the closest amount
  const gap = (e, o) => (e.amount && o.subtotal ? Math.abs(0.92 - e.amount / o.subtotal) : 1)
  const pairs = []
  for (const e of entries) for (const o of around(e.date, 10)) {
    const score = pairScore(e, o)
    if (score >= MIN) pairs.push({ score, gap: gap(e, o), e, o })
  }
  pairs.sort((a, b) => b.score - a.score || a.gap - b.gap || (a.o.order_sn < b.o.order_sn ? -1 : 1))
  for (const { e, o } of pairs) if (!out.has(e.key) && !used.has(o.order_sn)) take(e, o, 'match')

  // 2. a line left over that fits in an order already paired: that order was written as several lines
  for (const e of entries) {
    if (out.has(e.key)) continue
    const o = around(e.date, 1).find((x) => {
      if (!used.has(x.order_sn) || x.cancelled || !x.subtotal || e.titles.length > x.items.length || used.get(x.order_sn) + (e.amount ?? 0) > x.subtotal * 1.02) return false
      const text = textScore(e, x)
      return text && text.words >= 0.8 && text.numbers >= 0.5
    })
    if (o) take(e, o, 'shared')
  }

  // 3. same day, same amount and number of copies (a set is one item in the email: a large amount is enough),
  //    and no other candidate on either side
  const fits = (e, o) => !o.cancelled && e.amount != null && amountScore(e.amount, o.subtotal) === 1 && (unitsOf(o) === e.units || e.amount >= 500)
  const restE = entries.filter((e) => !out.has(e.key))
  const restO = (date) => around(date, 0).filter((o) => !used.has(o.order_sn))
  for (const e of restE) {
    const os = restO(e.date).filter((o) => fits(e, o))
    if (os.length === 1 && restE.filter((x) => x.date === e.date && !out.has(x.key) && fits(x, os[0])).length === 1) take(e, os[0], 'amount')
  }
  return out
}

const round = (v) => Math.round(v * 100) / 100

// The sheet's Shopee lines against the orders from the emails.
// entry: pairOrders' entry + { kind: 'sale' | 'no_price' | 'excluded', rows, note }; amount is what the shop received.
// order: pairOrders' order + { status, gross } (gross = item price × quantity, as in the Shopee sales report).
// Every sale on either side ends up in exactly one bucket, so the bridge from the emails' total to the sheet's adds up.
export function compareSales(entries, orders) {
  const pairs = pairOrders(entries, orders)
  const byOrder = new Map(orders.map((o) => [o.order_sn, { order: o, entries: [] }]))
  const firstMail = orders.reduce((m, o) => (o.date < m ? o.date : m), '9999')
  const lastSheet = entries.reduce((m, e) => (e.date > m ? e.date : m), '')
  const out = { matched: [], mail_only: [], newer: [], sheet_only: [], before_mail: [], mail_cancelled: [], sheet_excluded: [], excluded: [], no_price: [] }

  for (const e of entries) {
    const pair = pairs.get(e.key)
    if (pair) byOrder.get(pair.order_sn).entries.push({ ...e, how: pair.how })
    else if (e.kind === 'excluded') out.excluded.push({ date: e.date, entries: [e], order: null })
    else if (e.kind === 'no_price') out.no_price.push({ date: e.date, entries: [e], order: null })
    else out[e.date < firstMail ? 'before_mail' : 'sheet_only'].push({ date: e.date, entries: [e], order: null })
  }
  for (const { order, entries: es } of byOrder.values()) {
    const row = { date: order.date, order, entries: es, received: round(es.reduce((s, e) => s + (e.kind === 'sale' ? e.amount ?? 0 : 0), 0)) }
    const sale = es.some((e) => e.kind === 'sale')
    if (!es.length) { if (!order.cancelled) out[order.date > lastSheet ? 'newer' : 'mail_only'].push(row) }
    else if (sale) {
      out[order.cancelled ? 'mail_cancelled' : 'matched'].push(row)
      if (!order.cancelled) row.odd = !(row.received >= order.subtotal * 0.6 && row.received <= order.subtotal * 1.02)
    } else if (es.some((e) => e.kind === 'excluded')) out[order.cancelled ? 'excluded' : 'sheet_excluded'].push(row)
    else out.no_price.push(row)
  }
  for (const list of Object.values(out)) list.sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0))
  return { ...out, first_mail: orders.length ? firstMail : null, last_sheet: lastSheet || null }
}

// Totals of a comparison (already cut to a year or not): the steps from the emails' sales to the sheet's.
export function salesBridge(c) {
  const gross = (list) => round(list.reduce((s, r) => s + (r.order && !r.order.cancelled ? r.order.gross : 0), 0))
  const got = (list) => round(list.reduce((s, r) => s + r.entries.reduce((n, e) => n + (e.kind === 'sale' ? e.amount ?? 0 : 0), 0), 0))
  const live = (list) => list.filter((r) => r.order && !r.order.cancelled).length
  const step = (list, baht) => ({ n: list.length, baht })
  const noPriceMail = c.no_price.filter((r) => r.order && !r.order.cancelled)
  return {
    mail: { n: ['matched', 'mail_only', 'newer', 'sheet_excluded', 'no_price'].reduce((s, k) => s + live(c[k]), 0),
      baht: round(['matched', 'mail_only', 'newer', 'sheet_excluded', 'no_price'].reduce((s, k) => s + gross(c[k]), 0)) },
    mail_only: step(c.mail_only, gross(c.mail_only)),
    newer: step(c.newer, gross(c.newer)),
    sheet_excluded: step(c.sheet_excluded, gross(c.sheet_excluded)),
    no_price: step(noPriceMail, gross(noPriceMail)),
    matched: { n: c.matched.length, gross: gross(c.matched), baht: got(c.matched) },
    fees: round(gross(c.matched) - got(c.matched)),
    sheet_only: step(c.sheet_only, got(c.sheet_only)),
    before_mail: step(c.before_mail, got(c.before_mail)),
    mail_cancelled: step(c.mail_cancelled, got(c.mail_cancelled)),
    sheet: { baht: round(['matched', 'sheet_only', 'before_mail', 'mail_cancelled'].reduce((s, k) => s + got(c[k]), 0)),
      n: ['matched', 'sheet_only', 'before_mail', 'mail_cancelled'].reduce((s, k) => s + c[k].reduce((n, r) => n + r.entries.filter((e) => e.kind === 'sale').length, 0), 0) },
  }
}
