import { Router } from 'express'
import { query } from '../db.js'
import { HttpError, likeOf, paging } from '../lib/http.js'
import { namesForNickname, staffNicknames, withNickname } from '../lib/staff-nicknames.js'

export const router = Router()

// One row per movement with a display name and category resolved from whatever it points at
const MOVES = `
  SELECT m.id, m.occurred_at AS at, m.activity, m.quantity, m.issue_channel, m.history_only, coalesce(m.note, '') AS note, coalesce(m.operator, '') AS operator,
    CASE WHEN m.card_id IS NOT NULL THEN 'cards'
         WHEN m.book_id IS NOT NULL THEN 'books'
         WHEN tl.zone = 'การ์ดเกม' THEN 'cards' ELSE 'books' END AS item_kind,
    coalesce(nullif(b.title_jp, ''), nullif(bs.title_jp, '')) AS title_jp,
    coalesce(nullif(b.title_en, ''), nullif(bs.title_en, '')) AS title_en,
    coalesce(nullif(b.title_th, ''), nullif(bs.title_th, '')) AS title_th,
    b.volume_label, coalesce(b.cover_url, c.cover_url) AS cover_url,
    CASE WHEN b.id IS NOT NULL THEN coalesce(nullif(b.title_en, ''), nullif(b.title_th, ''), nullif(b.title_jp, ''), '')
              || CASE WHEN b.volume_label IS NOT NULL THEN ' เล่ม ' || b.volume_label ELSE '' END
         WHEN c.id IS NOT NULL THEN c.title
         ELSE 'จัดเข้าชั้น ' || coalesce(tl.code, '') END AS name,
    CASE WHEN b.id IS NOT NULL THEN coalesce(b.categories[1], 'ทั่วไป')
         WHEN c.id IS NOT NULL THEN coalesce(c.categories[1], 'ทั่วไป')
         ELSE coalesce(tl.zone, 'ทั่วไป') END AS category
  FROM "TD_stock_movements" m
  LEFT JOIN "MD_books" b ON b.id = m.book_id
  LEFT JOIN "MD_book_sets" bs ON bs.id = b.book_set_id
  LEFT JOIN "MD_cards" c ON c.id = m.card_id
  LEFT JOIN "MD_locations" tl ON tl.id = m.to_location_id`

// The report window: a from/to date range (whole days in Thai time) or the last N days.
// s and e are SQL expressions for its start and end; the previous window of the same length ends at s.
const DATE = /^\d{4}-\d{2}-\d{2}$/
const thaiDay = (n) => `($${n}::date::timestamp AT TIME ZONE 'Asia/Bangkok')`
function reportWindow(q) {
  if (q.from !== undefined || q.to !== undefined) {
    if (!DATE.test(q.from ?? '') || !DATE.test(q.to ?? '') || q.from > q.to) throw new HttpError(400, 'invalid date range')
    return { s: thaiDay(1), e: `(${thaiDay(2)} + interval '1 day')`, params: [q.from, q.to] }
  }
  const days = Math.min(365, Math.max(1, parseInt(q.days, 10) || 30))
  return { s: `(now() - $1 * interval '1 day')`, e: 'now()', params: [days] }
}

const pct = (cur, prev) => (prev > 0 ? Math.round(((cur - prev) / prev) * 100) : null)

router.get('/summary', async (req, res) => {
  const { s, e, params } = reportWindow(req.query)
  const cur = `at >= ${s} AND at < ${e}`
  const prev = `at >= ${s} - (${e} - ${s}) AND at < ${s}`
  const { rows } = await query(
    `SELECT count(*) FILTER (WHERE ${cur})::int AS total,
            count(*) FILTER (WHERE ${cur} AND activity = 'receive')::int AS received,
            count(*) FILTER (WHERE ${cur} AND activity = 'issue')::int AS issued,
            count(*) FILTER (WHERE ${prev})::int AS p_total,
            count(*) FILTER (WHERE ${prev} AND activity = 'receive')::int AS p_received,
            count(*) FILTER (WHERE ${prev} AND activity = 'issue')::int AS p_issued
       FROM (${MOVES}) x WHERE at >= ${s} - (${e} - ${s})`,
    params,
  )
  const years = (await query(
    `SELECT DISTINCT extract(year FROM occurred_at AT TIME ZONE 'Asia/Bangkok')::int AS y FROM "TD_stock_movements" ORDER BY y DESC`)).rows.map((x) => x.y)
  const r = rows[0]
  res.json({
    years,
    received: r.received, issued: r.issued, total: r.total,
    received_change_pct: pct(r.received, r.p_received),
    issued_change_pct: pct(r.issued, r.p_issued),
    total_change_pct: pct(r.total, r.p_total),
  })
})

// Money for the report: purchase cost of what was received (receipt line cost × qty)
// and sales value of what was issued as a sale (issue unit price × qty), split into books / cards.
// A book receipt without a line cost falls back to the book's current cost price.
router.get('/finance', async (req, res) => {
  const { s, e, params } = reportWindow(req.query)
  const { rows } = await query(
    `SELECT kind,
            coalesce(sum(qty) FILTER (WHERE activity = 'receive'), 0)::int AS received,
            coalesce(sum(qty * cost) FILTER (WHERE activity = 'receive'), 0)::float AS receive_cost,
            coalesce(sum(qty) FILTER (WHERE activity = 'receive' AND cost IS NULL), 0)::int AS received_unpriced,
            coalesce(sum(qty) FILTER (WHERE activity = 'issue' AND purpose = 'sale'), 0)::int AS sold,
            coalesce(sum(qty * price) FILTER (WHERE activity = 'issue' AND purpose = 'sale'), 0)::float AS sales,
            coalesce(sum(qty) FILTER (WHERE activity = 'issue' AND purpose = 'sale' AND price IS NULL), 0)::int AS sold_unpriced,
            coalesce(sum(qty) FILTER (WHERE activity = 'issue' AND purpose IS DISTINCT FROM 'sale'), 0)::int AS issued_other
       FROM (SELECT CASE WHEN m.card_id IS NOT NULL THEN 'cards' ELSE 'books' END AS kind,
                    m.activity, m.purpose, abs(m.quantity) AS qty, m.unit_price AS price,
                    coalesce((SELECT ri.cost_price FROM "TD_stock_receipt_items" ri
                      WHERE ri.receipt_id = m.receipt_id AND (ri.book_id = m.book_id OR ri.card_id = m.card_id)
                      ORDER BY ri.id LIMIT 1), b.cost_thb) AS cost
               FROM "TD_stock_movements" m LEFT JOIN "MD_books" b ON b.id = m.book_id
              WHERE m.occurred_at >= ${s} AND m.occurred_at < ${e}
                AND m.activity IN ('receive', 'issue') AND m.quantity IS NOT NULL
                AND (m.book_id IS NOT NULL OR m.card_id IS NOT NULL)) x
      GROUP BY kind`,
    params,
  )
  const empty = { received: 0, receive_cost: 0, received_unpriced: 0, sold: 0, sales: 0, sold_unpriced: 0, issued_other: 0 }
  const out = { books: { ...empty }, cards: { ...empty } }
  for (const r of rows) { const { kind, ...rest } = r; out[kind] = rest }
  res.json(out)
})

router.get('/', async (req, res) => {
  const { limit, offset } = paging(req.query, 20, 1000)
  const where = []
  const params = []
  const add = (sql, v) => { params.push(v); where.push(sql.replace('?', `$${params.length}`)) }
  const date = /^\d{4}-\d{2}-\d{2}$/
  for (const value of [req.query.from, req.query.to]) {
    if (value && (typeof value !== 'string' || !date.test(value))) throw new HttpError(400, 'invalid date')
  }
  if (req.query.from && req.query.to && req.query.from > req.query.to) throw new HttpError(400, 'invalid date range')
  if (date.test(req.query.from ?? '') || date.test(req.query.to ?? '')) {
    if (date.test(req.query.from ?? '')) add(`at >= (?::date::timestamp AT TIME ZONE 'Asia/Bangkok')`, req.query.from)
    if (date.test(req.query.to ?? '')) add(`at < (?::date::timestamp AT TIME ZONE 'Asia/Bangkok') + interval '1 day'`, req.query.to)
  } else {
    add(`at >= now() - ? * interval '1 day'`, Math.min(365, Math.max(1, parseInt(req.query.days, 10) || 30)))
  }
  if (['books', 'cards'].includes(req.query.item_type)) add('item_kind = ?', req.query.item_type)
  if (req.query.category) add('category = ?', req.query.category)
  const { activity, issue_channel: channel } = req.query
  if (channel !== undefined && channel !== 'all') {
    if (channel !== 'shopee' && channel !== 'facebook' && channel !== 'none') {
      throw new HttpError(400, 'invalid issue channel')
    }
    if (activity && activity !== 'all' && activity !== 'issue') {
      throw new HttpError(400, 'issue channel requires issue activity')
    }
    where.push("activity = 'issue'")
    if (channel === 'none') where.push('issue_channel IS NULL')
    else add('issue_channel = ?', channel)
  } else if (['receive', 'issue', 'set', 'shelve'].includes(activity)) {
    add('activity = ?', activity)
  }
  // past sales written down afterwards: 'only' them, or 'hide' them
  const { history } = req.query
  if (history === 'only') where.push('history_only')
  else if (history === 'hide') where.push('NOT history_only')
  else if (history !== undefined && history !== 'all') throw new HttpError(400, 'invalid history')
  const term = String(req.query.search ?? '').trim()
  const nicks = await staffNicknames()
  if (term) {
    params.push(likeOf(term)); const n = params.length
    params.push(namesForNickname(nicks, term))
    where.push(`(name ILIKE $${n} OR title_jp ILIKE $${n} OR title_th ILIKE $${n} OR note ILIKE $${n} OR operator ILIKE $${n} OR operator = ANY($${n + 1}::text[]))`)
  }
  const w = where.join(' AND ')
  const total = (await query(`SELECT count(*)::int AS n FROM (${MOVES}) x WHERE ${w}`, params)).rows[0].n
  const { rows } = await query(`SELECT * FROM (${MOVES}) x WHERE ${w} ORDER BY at DESC, id DESC LIMIT ${limit} OFFSET ${offset}`, params)
  const cats = await query(`SELECT DISTINCT category FROM (${MOVES}) x ORDER BY category`)
  res.json({ items: rows.map((r) => withNickname(nicks, r, 'operator')), total, categories: cats.rows.map((r) => r.category) })
})
