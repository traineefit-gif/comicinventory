import { Router } from 'express'
import { query } from '../db.js'
import { likeOf, paging } from '../lib/http.js'
import { compareSales, salesBridge } from '../lib/sales-match.js'

// The shop's own sales book, every channel (TD_sales_records, loaded by scripts/import-sales.js), and how its
// Shopee part compares with the orders read from the Shopee emails. Read only; stock is not involved.
export const router = Router()

const CHANNELS = ['shopee', 'preorder', 'facebook', 'walkin', 'waseda']
const KINDS = ['sale', 'no_price', 'excluded']
const yearOf = (q) => { const y = Number(q.year); return Number.isInteger(y) && y >= 2000 && y <= 2100 ? y : null }

router.get('/report', async (req, res) => {
  const year = yearOf(req.query)
  const params = year ? [year] : []
  const w = year ? 'AND extract(year FROM sold_on) = $1' : ''
  const [months, years, categories, others, notes] = await Promise.all([
    query(`SELECT to_char(sold_on, 'YYYY-MM') AS month, channel, sum(order_count)::int AS orders,
                  coalesce(sum(quantity), 0)::int AS units, coalesce(sum(amount), 0)::float AS baht
             FROM "TD_sales_records" WHERE kind = 'sale' ${w} GROUP BY 1, 2 ORDER BY 1, 2`, params),
    query(`SELECT extract(year FROM sold_on)::int AS year, channel, sum(order_count)::int AS orders, coalesce(sum(amount), 0)::float AS baht
             FROM "TD_sales_records" WHERE kind = 'sale' GROUP BY 1, 2 ORDER BY 1 DESC, 2`),
    query(`SELECT category, sum(order_count)::int AS orders, coalesce(sum(quantity), 0)::int AS units, coalesce(sum(amount), 0)::float AS baht
             FROM "TD_sales_records" WHERE kind = 'sale' ${w} GROUP BY 1`, params),
    query(`SELECT kind, count(DISTINCT group_key)::int AS n, coalesce(sum(amount), 0)::float AS baht
             FROM "TD_sales_records" WHERE kind <> 'sale' ${w} GROUP BY 1`, params),
    query(`SELECT value FROM "SYS_settings" WHERE key = 'sales_report'`),
  ])
  res.json({
    year, months: months.rows, by_year: years.rows, categories: categories.rows,
    not_counted: Object.fromEntries(others.rows.map((r) => [r.kind, { n: r.n, baht: r.baht }])),
    checks: notes.rows[0]?.value.checks ?? [], imported_at: notes.rows[0]?.value.imported_at ?? null,
  })
})

router.get('/records', async (req, res) => {
  const { limit, offset } = paging(req.query, 25, 100)
  const where = [], params = []
  const add = (sql, v) => { params.push(v); where.push(sql.replaceAll('?', '$' + params.length)) }
  add('kind = ?', KINDS.includes(req.query.kind) ? req.query.kind : 'sale')
  const year = yearOf(req.query)
  if (year) add('extract(year FROM sold_on) = ?', year)
  if (CHANNELS.includes(req.query.channel)) add('channel = ?', req.query.channel)
  const term = String(req.query.search ?? '').trim().slice(0, 100)
  if (term) add('(title ILIKE ? OR note ILIKE ?)', likeOf(term))
  const w = 'WHERE ' + where.join(' AND ')
  const sum = (await query(`SELECT count(*)::int AS n, coalesce(sum(amount), 0)::float AS baht FROM "TD_sales_records" ${w}`, params)).rows[0]
  const { rows } = await query(
    `SELECT id, group_key, to_char(sold_on, 'YYYY-MM-DD') AS sold_on, to_char(paid_on, 'YYYY-MM-DD') AS paid_on, channel, category, title,
            quantity, amount, note, source_sheet, source_row
       FROM "TD_sales_records" ${w} ORDER BY sold_on DESC, id LIMIT ${limit} OFFSET ${offset}`, params)
  res.json({ items: rows, total: sum.n, baht: sum.baht })
})

// GET /api/sales/shopee-compare — paired afresh from both sides (kept for a minute: every year tab asks again)
let cache = { at: 0, value: null, pending: null }
async function comparison() {
  if (cache.value && Date.now() - cache.at < 60000) return cache.value
  cache.pending ??= loadComparison()
    .then((value) => { cache = { at: Date.now(), value, pending: null }; return value })
    .catch((e) => { cache.pending = null; throw e })
  return cache.pending
}
async function loadComparison() {
  const [lines, mail] = await Promise.all([
    query(`SELECT kind, group_key, to_char(sold_on, 'YYYY-MM-DD') AS date, title, quantity, amount, note, source_row
             FROM "TD_sales_records" WHERE channel = 'shopee' AND NOT (kind = 'excluded' AND note LIKE 'แถวซ้ำ%') ORDER BY id`),
    query(`SELECT order_sn, status, to_char(coalesce(ordered_at, last_email_at) AT TIME ZONE 'Asia/Bangkok', 'YYYY-MM-DD') AS date, items, subtotal
             FROM "TD_shopee_orders" WHERE direction = 'sale' ORDER BY order_sn`),
  ])
  if (!lines.rowCount) return null
  const groups = new Map()
  for (const r of lines.rows) {
    const e = groups.get(r.group_key) ?? { key: r.group_key, kind: r.kind, date: r.date, titles: [], units: 0, amount: null, rows: [], note: null }
    e.titles.push(r.title)
    e.units += r.quantity ?? 0
    if (r.amount != null) e.amount = (e.amount ?? 0) + r.amount
    e.rows.push(r.source_row)
    e.note ??= r.note
    groups.set(r.group_key, e)
  }
  const orders = mail.rows.map((o) => ({
    ...o, cancelled: o.status === 'cancelled',
    gross: Math.round(o.items.reduce((s, it) => s + (Number(it.price) || 0) * (Number(it.quantity) || 0), 0) * 100) / 100,
  }))
  return compareSales([...groups.values()], orders)
}

const line = (r) => ({
  date: r.date, odd: r.odd,
  order: r.order && { order_sn: r.order.order_sn, status: r.order.status, gross: r.order.gross,
    items: r.order.items.map((it) => ({ name: it.name, option: it.option, quantity: it.quantity })) },
  entries: r.entries.map((e) => ({ date: e.date, titles: e.titles, units: e.units, amount: e.amount, rows: e.rows, kind: e.kind, how: e.how, note: e.note })),
})
const LISTS = ['mail_only', 'sheet_only', 'mail_cancelled', 'sheet_excluded', 'no_price', 'excluded']
router.get('/shopee-compare', async (req, res) => {
  const all = await comparison()
  if (!all) return res.json({ empty: true })
  const { first_mail, last_sheet, ...lists } = all
  const year = yearOf(req.query)
  const c = Object.fromEntries(Object.entries(lists).map(([k, l]) => [k, year ? l.filter((r) => r.date.startsWith(year + '-')) : l]))
  const months = new Map()
  const month = (d) => { const k = d.slice(0, 7); if (!months.has(k)) months.set(k, { month: k, mail_orders: 0, mail_baht: 0, sheet_orders: 0, sheet_baht: 0 }); return months.get(k) }
  for (const r of Object.values(c).flat()) {
    const m = month(r.date) // a pair counts in the month of the order, on both sides
    if (r.order && !r.order.cancelled) { m.mail_orders++; m.mail_baht += r.order.gross }
    for (const e of r.entries) if (e.kind === 'sale') { m.sheet_orders++; m.sheet_baht += e.amount ?? 0 }
  }
  res.json({
    year, first_mail, last_sheet, bridge: salesBridge(c),
    years: [...new Set(Object.values(lists).flat().map((r) => Number(r.date.slice(0, 4))))].sort((a, b) => b - a),
    months: [...months.values()].sort((a, b) => (a.month < b.month ? -1 : 1)),
    how: Object.fromEntries(['match', 'amount', 'shared'].map((h) => [h, c.matched.filter((r) => r.entries.some((e) => e.how === h)).length])),
    lists: { ...Object.fromEntries(LISTS.map((k) => [k, c[k].map(line)])), odd: c.matched.filter((r) => r.odd).map(line), guessed: c.matched.filter((r) => r.entries.some((e) => e.how === 'amount')).map(line) },
  })
})
