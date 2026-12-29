// Turns the sales report workbook (and the original sales book) into rows of TD_sales_records.
const CHANNEL = { Shopee: 'shopee', 'Pre-Order': 'preorder', Facebook: 'facebook', หน้าร้าน: 'walkin', Waseda: 'waseda' }
const SHEET_CHANNEL = { Shopee: 'shopee', FB: 'facebook', 'Walk-in': 'walkin', Waseda: 'waseda' }
const CARD = /เกมการ์ด|card game|pokemon card/i

const day = (v) => (v instanceof Date && !Number.isNaN(v.getTime()) ? v.toISOString().slice(0, 10) : null)
const text = (v) => (v == null ? null : String(v).trim() || null)
const number = (v) => (typeof v === 'number' && Number.isFinite(v) ? v : null)

export function salesFromSheets(report, source) {
  const find = (book, name) => {
    const s = book.find((x) => x.sheet === name)
    if (!s) throw new Error(`Sheet "${name}" not found`)
    return s.data
  }
  // rows under the header row that starts with the given cell, so an added line above does not matter
  const table = (name, first) => {
    const data = find(report, name)
    const h = data.findIndex((r) => r[0] === first)
    if (h < 0) throw new Error(`Header of sheet "${name}" not found`)
    return data.slice(h + 1)
  }
  const base = (kind, key, r) => {
    if (!r.sold_on || !r.title || !r.channel || !r.source_sheet || !r.source_row) throw new Error(`Incomplete line: ${r.source_sheet} ${r.source_row}`)
    return { kind, group_key: key, category: CARD.test(r.title) ? 'cards' : 'books', paid_on: null, order_count: 0, note: null, ...r }
  }

  const records = []
  for (const [no, sold, paid, channel, title, qty, , amount, counts, note, sheet, row] of table('รายการขาย', 'ออเดอร์')) {
    if (no == null) continue
    records.push(base('sale', 'S' + no, { sold_on: day(sold), paid_on: day(paid), channel: CHANNEL[channel], title: text(title), quantity: number(qty), amount: number(amount), order_count: counts ? 1 : 0, note: text(note), source_sheet: sheet, source_row: row }))
  }
  for (const [no, sold, channel, title, qty, note, sheet, row] of table('ไม่มีราคา', 'ชุดที่')) {
    if (no == null) continue
    records.push(base('no_price', 'N' + no, { sold_on: day(sold), channel: CHANNEL[channel], title: text(title), quantity: number(qty), amount: null, note: text(note), source_sheet: sheet, source_row: row }))
  }
  // "หัก: <title>" lines of the reconciliation name the sheet and row they were left out from
  for (const [label, , why] of table('กระทบยอด', 'รายการ')) {
    const m = /^หัก:/.test(label ?? '') && String(why).match(/^(.*) \(ชีต (.+) แถว (\d+)\)$/)
    if (!m) continue
    const r = find(source, m[2])[Number(m[3]) - 1] ?? []
    records.push(base('excluded', 'X' + m[3], { sold_on: day(r[2]), channel: SHEET_CHANNEL[m[2]], title: text(r[4]), quantity: number(r[5]), amount: number(r[7]), note: m[1], source_sheet: m[2], source_row: Number(m[3]) }))
  }
  const seen = new Set()
  for (const r of records) {
    const k = r.source_sheet + ' ' + r.source_row
    if (seen.has(k)) throw new Error('Line used twice: ' + k)
    seen.add(k)
  }
  const checks = table('จุดที่ควรตรวจ', 'ตำแหน่ง').filter((r) => r[0]).map(([where, found, used]) => ({ where: text(where), found: text(found), used: text(used) }))
  const total = Math.round(records.reduce((s, r) => s + (r.kind === 'sale' ? r.amount ?? 0 : 0), 0) * 100) / 100
  return { records, checks, total }
}
