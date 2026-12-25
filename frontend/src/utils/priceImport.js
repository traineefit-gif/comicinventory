import { ISBN_RE, normIsbn } from './bookCode.js'
import { validPrice } from './validation.js'

// Read a price list: a CSV file, or cells copied from Excel (tab separated). Columns are ISBN, price, and an optional cost.
// A first row without an ISBN is a header and may name the columns in any order (ISBN / ราคา / price / ทุน / cost).
// Returns { rows: [{ line, isbn, price?, cost?, error? }], header } where error is an i18n key.
export const MAX_ROWS = 10000
const MAX_MONEY = 9999999

// one CSV line or Excel row into cells; quotes may wrap a cell that holds the separator ("1,200")
function cells(line, sep) {
  const out = []
  let cur = ''
  let quoted = false
  for (let i = 0; i < line.length; i++) {
    const ch = line[i]
    if (quoted) {
      if (ch === '"' && line[i + 1] === '"') { cur += '"'; i++ }
      else if (ch === '"') quoted = false
      else cur += ch
    } else if (ch === '"' && cur.trim() === '') { quoted = true; cur = '' }
    else if (ch === sep) { out.push(cur.trim()); cur = '' }
    else cur += ch
  }
  out.push(cur.trim())
  return out
}

const isbnOf = (v) => normIsbn(String(v ?? '').replace(/^'/, ''))
const looksIsbn = (v) => ISBN_RE.test(isbnOf(v))
// "฿1,200.00" -> "1200.00"; '' -> undefined
const moneyText = (v) => {
  const s = String(v ?? '').replace(/[฿\s]|บาท|THB/gi, '').replace(/,(?=\d{3}(\D|$))/g, '')
  return s === '' || s === '-' ? undefined : s
}

function columns(head) {
  const find = (re, not) => head.findIndex((h) => re.test(h) && !(not && not.test(h)))
  const isbn = find(/isbn|รหัส|barcode|บาร์โค้ด/i)
  const cost = find(/cost|ทุน|原価/i)
  const price = find(/price|ราคา|価格/i, /cost|ทุน|原価/i)
  return { isbn, price, cost }
}

export function parsePriceList(text) {
  const lines = String(text ?? '').replace(/^\uFEFF/, '').split(/\r\n|\n|\r/)
  const filled = lines.map((l, i) => [l, i + 1]).filter(([l]) => l.trim() !== '')
  if (!filled.length) return { rows: [], header: false, tooMany: false }
  const first = filled[0][0]
  const sep = first.includes('\t') ? '\t' : (first.split(';').length > first.split(',').length ? ';' : ',')
  let col = { isbn: 0, price: 1, cost: 2 }
  let header = false
  const head = cells(first, sep)
  if (!head.some(looksIsbn)) {
    header = true
    const named = columns(head)
    if (named.isbn >= 0 && (named.price >= 0 || named.cost >= 0)) col = named
    filled.shift()
  }
  const tooMany = filled.length > MAX_ROWS
  const seen = new Map()
  const rows = filled.slice(0, MAX_ROWS).map(([l, line]) => {
    const c = cells(l, sep)
    const raw = c[col.isbn] ?? ''
    const row = { line, isbn: isbnOf(raw) }
    const price = col.price >= 0 ? moneyText(c[col.price]) : undefined
    const cost = col.cost >= 0 ? moneyText(c[col.cost]) : undefined
    if (/e\+?\d+$/i.test(raw)) return { ...row, error: 'imp.errSci' }
    if (!ISBN_RE.test(row.isbn)) return { ...row, error: 'imp.errIsbn' }
    if (price !== undefined && !validPrice(price, MAX_MONEY)) return { ...row, error: 'imp.errPrice' }
    if (cost !== undefined && !validPrice(cost, MAX_MONEY)) return { ...row, error: 'imp.errCost' }
    if (price === undefined && cost === undefined) return { ...row, error: 'imp.errEmpty' }
    if (price !== undefined) row.price = Number(price)
    if (cost !== undefined) row.cost = Number(cost)
    if (seen.has(row.isbn)) return { ...row, error: 'imp.errDuplicate', first: seen.get(row.isbn) }
    seen.set(row.isbn, line)
    return row
  })
  return { rows, header, tooMany }
}
