import { createHash, timingSafeEqual } from 'node:crypto'
import express, { Router } from 'express'
import { query, tx } from '../db.js'
import { HttpError, likeOf, paging } from '../lib/http.js'
import { limiter } from '../middleware/access.js'
import { parseShopeeEmail } from '../lib/shopee-email.js'

const SYNC_KEY = process.env.SHOPEE_SYNC_KEY?.trim() || ''
const digest = (s) => createHash('sha256').update(String(s)).digest()

// ---- ingest: called by the Apps Script in the shop's Gmail, not by the browser ----
// POST /api/shopee/ingest   header X-Sync-Key: <SHOPEE_SYNC_KEY>
// body { emails: [{ id, date, subject, body }] }  (body = the email's HTML)
export const ingest = Router()
ingest.use(limiter(30, 'shopee-ingest'))
ingest.use(express.json({ limit: '4mb' }))
ingest.use((req, res, next) => {
  const key = req.get('x-sync-key') ?? ''
  if (SYNC_KEY.length < 32) return res.status(503).json({ error: 'shopee sync is not configured' })
  if (!timingSafeEqual(digest(key), digest(SYNC_KEY))) return res.status(401).json({ error: 'invalid sync key' })
  next()
})

const STATUSES = ['confirmed', 'to_ship', 'shipped', 'delivered', 'completed', 'cancelled', 'other']

ingest.post('/', async (req, res) => {
  const emails = req.body?.emails
  if (!Array.isArray(emails) || emails.length > 20) throw new HttpError(400, 'emails must be an array of at most 20')
  const result = { saved: 0, duplicate: 0, skipped: 0 }
  for (const e of emails) {
    const id = typeof e?.id === 'string' ? e.id.trim().slice(0, 200) : ''
    const at = new Date(e?.date)
    const order = id && !Number.isNaN(at.getTime()) ? parseShopeeEmail({ subject: e.subject, body: e.body }) : null
    if (!order || !STATUSES.includes(order.status)) { result.skipped++; continue }
    const saved = await tx(async (c) => {
      const fresh = (await c.query(
        `INSERT INTO "TD_shopee_emails" (message_id, order_sn, status, subject, received_at) VALUES ($1, $2, $3, $4, $5)
         ON CONFLICT (message_id) DO NOTHING RETURNING message_id`,
        [id, order.order_sn, order.status, order.subject, at.toISOString()])).rowCount
      if (!fresh) return false
      // the newest email decides the status; order details fill in whatever is still missing
      await c.query(
        `INSERT INTO "TD_shopee_orders" AS o (order_sn, direction, status, counterparty, cod, ordered_at, items, subtotal, shipping, total, last_email_at)
         VALUES ($1, $2, $3, $4, $5, $6, $7::jsonb, $8, $9, $10, $11)
         ON CONFLICT (order_sn) DO UPDATE SET
           status = CASE WHEN EXCLUDED.last_email_at >= o.last_email_at THEN EXCLUDED.status ELSE o.status END,
           counterparty = coalesce(o.counterparty, EXCLUDED.counterparty),
           cod = o.cod OR EXCLUDED.cod,
           ordered_at = coalesce(o.ordered_at, EXCLUDED.ordered_at),
           items = CASE WHEN jsonb_array_length(o.items) = 0 OR (EXCLUDED.last_email_at >= o.last_email_at AND jsonb_array_length(EXCLUDED.items) > 0)
                        THEN EXCLUDED.items ELSE o.items END,
           subtotal = CASE WHEN EXCLUDED.last_email_at >= o.last_email_at AND EXCLUDED.status <> 'cancelled' THEN coalesce(EXCLUDED.subtotal, o.subtotal) ELSE coalesce(o.subtotal, EXCLUDED.subtotal) END,
           shipping = CASE WHEN EXCLUDED.last_email_at >= o.last_email_at AND EXCLUDED.status <> 'cancelled' THEN coalesce(EXCLUDED.shipping, o.shipping) ELSE coalesce(o.shipping, EXCLUDED.shipping) END,
           total = CASE WHEN EXCLUDED.last_email_at >= o.last_email_at AND EXCLUDED.status <> 'cancelled' THEN coalesce(EXCLUDED.total, o.total) ELSE coalesce(o.total, EXCLUDED.total) END,
           last_email_at = greatest(o.last_email_at, EXCLUDED.last_email_at),
           updated_at = now()`,
        [order.order_sn, order.direction, order.status, order.counterparty, order.cod, order.ordered_at,
          JSON.stringify(order.items), order.subtotal, order.shipping, order.total, at.toISOString()])
      return true
    })
    result[saved ? 'saved' : 'duplicate']++
  }
  res.json(result)
})

// ---- list for the web page (behind the normal staff login) ----
export const router = Router()

// Year and month filter, read in Thai time, on the order date (or the latest email when the order date is missing).
const ORDER_TIME = `(coalesce(ordered_at, last_email_at) AT TIME ZONE 'Asia/Bangkok')`
function period(q, add) {
  const year = Number(q.year)
  const month = Number(q.month)
  if (Number.isInteger(year) && year >= 2000 && year <= 2100) add(`extract(year FROM ${ORDER_TIME}) = ?`, year)
  if (Number.isInteger(month) && month >= 1 && month <= 12) add(`extract(month FROM ${ORDER_TIME}) = ?`, month)
}
function filters() {
  const where = []
  const params = []
  const add = (sql, v) => { params.push(v); where.push(sql.replace('?', '$' + params.length)) }
  const sql = () => (where.length ? 'WHERE ' + where.join(' AND ') : '')
  return { where, params, add, sql }
}

router.get('/summary', async (req, res) => {
  const f = filters()
  period(req.query, f.add)
  const { rows } = await query(
    `SELECT direction, status, count(*)::int AS n, coalesce(sum(total), 0)::float AS total, max(last_email_at) AS last_at
       FROM "TD_shopee_orders" ${f.sql()} GROUP BY direction, status`, f.params)
  const years = (await query(`SELECT DISTINCT extract(year FROM ${ORDER_TIME})::int AS y FROM "TD_shopee_orders" ORDER BY y DESC`)).rows.map((r) => r.y)
  const last = (await query('SELECT max(created_at) AS at FROM "TD_shopee_emails"')).rows[0].at
  res.json({ groups: rows, years, last_sync_at: last })
})

router.get('/orders', async (req, res) => {
  const { limit, offset } = paging(req.query, 20, 100)
  const { where, params, add, sql } = filters()
  period(req.query, add)
  if (['sale', 'purchase'].includes(req.query.direction)) add('direction = ?', req.query.direction)
  if (STATUSES.includes(req.query.status)) add('status = ?', req.query.status)
  else if (req.query.status === 'open') where.push("status IN ('confirmed', 'to_ship')")
  const term = String(req.query.search ?? '').trim().slice(0, 100)
  if (term) add('(order_sn ILIKE ? OR counterparty ILIKE $X OR items::text ILIKE $X)'.replaceAll('$X', '$' + (params.length + 1)), likeOf(term))
  const w = sql()
  const total = (await query(`SELECT count(*)::int AS n FROM "TD_shopee_orders" ${w}`, params)).rows[0].n
  const { rows } = await query(
    `SELECT o.order_sn, o.direction, o.status, o.counterparty, o.cod, o.ordered_at, o.items, o.subtotal, o.shipping, o.total, o.last_email_at,
            coalesce((SELECT json_agg(json_build_object('status', e.status, 'at', e.received_at) ORDER BY e.received_at)
                        FROM "TD_shopee_emails" e WHERE e.order_sn = o.order_sn), '[]') AS history
       FROM "TD_shopee_orders" o ${w}
      ORDER BY coalesce(o.ordered_at, o.last_email_at) DESC, o.id DESC LIMIT ${limit} OFFSET ${offset}`, params)
  res.json({ items: rows, total })
})
