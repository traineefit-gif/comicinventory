import { cutNote, splitPrice } from './shopee-cut.js'
import { normTitle } from './shopee-match.js'

// The checked workbook of past Shopee sales → issue rows for the movement history (history_only: stock is not changed).
// Nothing here touches the database; scripts/import-history.js does.

const text = (v) => (v == null ? '' : String(v).trim())
const satang = (v) => Math.round(Number(v) * 100)

// Shown as who recorded the row, so rows nobody has checked yet can be seen and searched for. The least sure comes first.
export const REVIEW = ['ย้อนหลัง · มีข้อสังเกต', 'ย้อนหลัง · รอตรวจ', 'ย้อนหลัง · ตรวจแล้ว']

const codeKey = (v) => text(v).toUpperCase().replace(/[^A-Z0-9]/g, '')

// The box or pack a card listing sold: same set code ("[OP-09]") and kind, or a product whose title is in the listing.
// → { card, sure }: sure is false when the listing does not say box or pack and the price had to decide.
export function cardOf(name, option, unitPrice, cards) {
  const said = `${name} ${option}`
  const box = /ราคาต่อ\s*(?:1\s*)?กล่อง/.test(said), pack = /ราคาต่อ\s*(?:1\s*)?ซอง/.test(said)
  const code = codeKey(said.match(/\[\s*([A-Za-z]{1,4}-?\d+[A-Za-z]?)\s*\]/)?.[1] ?? said.match(/\b([A-Z]{2}-[A-Z]\d{2})\b/)?.[1])
  const kind = box ? 'box' : pack ? 'pack' : unitPrice >= 1000 ? 'box' : 'pack'
  const found = code ? cards.filter((c) => codeKey(c.set_code) === code && c.product_type === kind)
    : cards.filter((c) => c.product_type !== 'single' && normTitle(c.title).length > 8 && normTitle(name).includes(normTitle(c.title)))
  return { card: found.length === 1 ? found[0] : null, sure: !code || box || pack }
}

// rows of a sheet as objects keyed by its header row
function table(book, name, need) {
  const sheet = book.find((s) => s.sheet === name)
  if (!sheet) throw new Error(`Sheet "${name}" not found`)
  const [head = [], ...rows] = sheet.data
  const names = head.map(text)
  for (const n of need) if (!names.includes(n)) throw new Error(`Column "${n}" of sheet "${name}" not found`)
  return rows.map((r, i) => ({ ...Object.fromEntries(names.map((n, k) => [n, r[k]])), where: `${name} แถว ${i + 2}` }))
    .filter((r) => text(r['เลขคำสั่งซื้อ']))
}

// → { lines: [{ where, order_sn, book: { id } | { isbn } or card: { id } | { ean13 } | { name, option }, isbn?, quantity, amount }], wrong, unchecked, open }
// wrong = lines marked ผิด, unchecked = lines with a remark nobody answered, open = lines still without a book
export function historyFromSheets(book) {
  const MATCHED = ['เลขคำสั่งซื้อ', 'รหัสหนังสือ', 'ISBN', 'จำนวน', 'ยอดขาย (บาท)', 'ข้อสังเกต', 'ผลตรวจ (ผิด = ไม่นำเข้า)']
  const ANSWER = 'คำตอบของคุณ (รหัสหนังสือ / ISBN)'
  const lines = []
  let wrong = 0, unchecked = 0, open = 0
  const push = (line) => {
    if (!Number.isInteger(line.quantity) || line.quantity < 1 || !(satang(line.amount) >= 0)) throw new Error(`Bad quantity or amount: ${line.where}`)
    lines.push(line)
  }
  for (const r of table(book, 'จับคู่ได้', MATCHED)) {
    const mark = text(r['ผลตรวจ (ผิด = ไม่นำเข้า)'])
    if (mark && mark !== 'ถูก' && mark !== 'ผิด') throw new Error(`Mark must be ถูก or ผิด: ${r.where}`)
    if (mark === 'ผิด') { wrong++; continue }
    if (!mark && text(r['ข้อสังเกต'])) unchecked++
    const id = Number(text(r['รหัสหนังสือ']))
    if (!Number.isSafeInteger(id) || id < 1) throw new Error(`Bad book id: ${r.where}`)
    push({ where: r.where, order_sn: text(r['เลขคำสั่งซื้อ']), book: { id }, isbn: text(r.ISBN), quantity: Number(r['จำนวน']), amount: Number(r['ยอดขาย (บาท)']),
      review: mark === 'ถูก' ? 2 : text(r['ข้อสังเกต']) ? 0 : 1 })
  }
  for (const r of table(book, 'ต้องจับคู่เอง', ['เลขคำสั่งซื้อ', 'ชื่อสินค้าใน Shopee', 'ตัวเลือก', 'เหตุผล', 'จำนวน', 'ยอดขาย (บาท)', ANSWER])) {
    const answers = [...new Set(text(r[ANSWER]).split(/[\s,]+/).filter(Boolean))]
    const isCard = text(r['เหตุผล']) === 'การ์ด'
    const quantity = Number(r['จำนวน'])
    if (!answers.length && isCard) { // cards are found by their set code
      push({ where: r.where, order_sn: text(r['เลขคำสั่งซื้อ']), card: { name: text(r['ชื่อสินค้าใน Shopee']), option: text(r['ตัวเลือก']) }, quantity, amount: Number(r['ยอดขาย (บาท)']), review: 1 })
      continue
    }
    if (!answers.length) { open++; continue }
    // the price of the line is shared evenly between the books it stands for
    const shares = splitPrice(Number(r['ยอดขาย (บาท)']), answers.length)
    answers.forEach((a, i) => {
      const isbn = a.replaceAll('-', '').toUpperCase()
      if (isCard) {
        if (!/^\d{1,8}$|^\d{13}$/.test(a)) throw new Error(`Bad answer "${a}": ${r.where}`)
        push({ where: r.where, order_sn: text(r['เลขคำสั่งซื้อ']), card: a.length === 13 ? { ean13: a } : { id: Number(a) }, quantity, amount: shares[i], review: 2 })
        return
      }
      const target = /^(\d{13}|\d{9}[\dX])$/.test(isbn) ? { isbn } : /^\d{1,8}$/.test(a) ? { id: Number(a) } : null
      if (!target) throw new Error(`Bad answer "${a}": ${r.where}`)
      push({ where: r.where, order_sn: text(r['เลขคำสั่งซื้อ']), book: target, quantity, amount: shares[i], review: 2 }) // a person named the book
    })
  }
  return { lines, wrong, unchecked, open }
}

// orders: [{ order_sn, direction, status, ordered_at, gross }], books: [{ id, isbn }], cards: [{ id, title, set_code, product_type, ean13 }], before: Date of the first real stock cut
// → { rows: [{ order_sn, note, book_id | card_id, quantity, unit_price, occurred_at, operator }], problems: [text] }
// One row per order, item and price: copies whose shares differ by a satang get their own row, so the money adds up.
export function historyRows(lines, orders, books, cards, before) {
  const byOrder = new Map(orders.map((o) => [o.order_sn, o]))
  const byId = new Map(books.map((b) => [Number(b.id), b]))
  const byIsbn = new Map(books.filter((b) => b.isbn).map((b) => [b.isbn, b]))
  const rows = new Map(), spent = new Map(), problems = []
  for (const l of lines) {
    const o = byOrder.get(l.order_sn)
    let b, review = l.review ?? 1
    if (l.card?.name) {
      const hit = cardOf(l.card.name, l.card.option, l.amount / l.quantity, cards)
      b = hit.card
      if (!hit.sure) review = 0
    } else if (l.card) b = cards.find((c) => (l.card.id ? Number(c.id) === l.card.id : c.ean13 === l.card.ean13))
    else b = l.book.id ? byId.get(l.book.id) : byIsbn.get(l.book.isbn)
    const why = !o ? 'ไม่พบคำสั่งซื้อ'
      : o.direction !== 'sale' ? 'ไม่ใช่คำสั่งขาย'
        : o.status === 'cancelled' ? 'คำสั่งถูกยกเลิก'
          : !o.ordered_at ? 'ไม่มีวันที่สั่งซื้อ'
            : new Date(o.ordered_at) >= before ? 'อยู่ในช่วงที่ตัดสต็อกจริงแล้ว'
              : !b ? (l.card ? 'ไม่พบการ์ดในระบบ' : 'ไม่พบหนังสือในระบบ')
                : l.isbn && b.isbn !== l.isbn ? 'ISBN ไม่ตรงกับรหัสหนังสือ' : null
    if (why) { problems.push(`${l.where} (${l.order_sn}): ${why}`); continue }
    spent.set(l.order_sn, (spent.get(l.order_sn) ?? 0) + satang(l.amount))
    for (const price of splitPrice(l.amount, l.quantity)) {
      const key = `${l.order_sn} ${l.card ? 'card' : 'book'} ${b.id} ${price}`
      const row = rows.get(key) ?? { order_sn: l.order_sn, note: cutNote(l.order_sn), [l.card ? 'card_id' : 'book_id']: Number(b.id), quantity: 0, unit_price: price, occurred_at: o.ordered_at, review: 2 }
      row.quantity++
      row.review = Math.min(row.review, review)
      rows.set(key, row)
    }
  }
  for (const [sn, sum] of spent) if (sum > satang(byOrder.get(sn).gross)) problems.push(`${sn}: ยอดรวมในไฟล์มากกว่ายอดของคำสั่งซื้อ`)
  return { rows: [...rows.values()].map(({ review, ...r }) => ({ ...r, operator: REVIEW[review] })), problems }
}
