import { createHash, timingSafeEqual } from 'node:crypto'
import express, { Router } from 'express'
import { query, tx } from '../db.js'
import { HttpError, likeOf, paging } from '../lib/http.js'
import { limiter } from '../middleware/access.js'
import { parseShopeeEmail } from '../lib/shopee-email.js'
import { matchSet, pickBooks, titleIndex, volumesOf } from '../lib/shopee-match.js'
import { CUT_SINCE, RETURN_REASONS, cutNote, cutStart, returnNote, returnReason, suggestLine } from '../lib/shopee-cut.js'
import { money } from '../lib/validation.js'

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
// items read by the old parser: an empty option swallowed the next line, so an option holds "จำนวน:"
const BROKEN_ITEMS = `EXISTS (SELECT 1 FROM jsonb_array_elements(items) it WHERE it->>'option' ~ 'จำนวน\\s*:')`

// GET /api/shopee/ingest/repair → the order numbers whose emails should be sent again
ingest.get('/repair', async (req, res) => {
  const { rows } = await query(`SELECT order_sn FROM "TD_shopee_orders" WHERE ${BROKEN_ITEMS} ORDER BY order_sn`)
  res.json({ orders: rows.map((r) => r.order_sn) })
})

ingest.post('/', async (req, res) => {
  const emails = req.body?.emails
  if (!Array.isArray(emails) || emails.length > 20) throw new HttpError(400, 'emails must be an array of at most 20')
  const result = { saved: 0, duplicate: 0, skipped: 0, repaired: 0 }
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
      if (!fresh) {
        // An email sent again (see repairShopeeOrders in the Apps Script) re-reads the items of an order that
        // the old parser read wrong; any other repeat changes nothing.
        if (order.items.length) {
          const fixed = (await c.query(
            `UPDATE "TD_shopee_orders" SET items = $2::jsonb, updated_at = now()
              WHERE order_sn = $1 AND ${BROKEN_ITEMS} AND $2::jsonb IS DISTINCT FROM items`,
            [order.order_sn, JSON.stringify(order.items)])).rowCount
          if (fixed) result.repaired++
        }
        return false
      }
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
  // baht = item price × quantity, the same sales figure as /report; total = what the buyer paid, with shipping and after discounts
  const { rows } = await query(
    `SELECT direction, status, count(*)::int AS n, coalesce(sum(baht), 0)::float AS baht, coalesce(sum(shipping), 0)::float AS shipping,
            coalesce(sum(total), 0)::float AS total, max(last_email_at) AS last_at
       FROM (SELECT o.*, (SELECT sum((it->>'price')::numeric * (it->>'quantity')::int) FROM jsonb_array_elements(o.items) it) AS baht
               FROM "TD_shopee_orders" o ${f.sql()}) x GROUP BY direction, status`, f.params)
  const years = (await query(`SELECT DISTINCT extract(year FROM ${ORDER_TIME})::int AS y FROM "TD_shopee_orders" ORDER BY y DESC`)).rows.map((r) => r.y)
  // emails count by the day they arrived (Thai time), under the same year and month filter
  const e = filters()
  period(req.query, (sql, v) => e.add(sql.replaceAll(ORDER_TIME, "(received_at AT TIME ZONE 'Asia/Bangkok')"), v))
  const mail = (await query(`SELECT count(*)::int AS n, max(created_at) AS at FROM "TD_shopee_emails" ${e.sql()}`, e.params)).rows[0]
  const last = e.params.length ? (await query('SELECT max(created_at) AS at FROM "TD_shopee_emails"')).rows[0].at : mail.at
  res.json({ groups: rows, years, emails: mail.n, last_sync_at: last })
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
            (SELECT coalesce(sum(m.quantity), 0)::int FROM "TD_stock_movements" m WHERE m.activity = 'issue' AND m.note = 'Shopee ' || o.order_sn AND NOT m.history_only) AS cut_units,
            (SELECT coalesce(sum(m.quantity), 0)::int FROM "TD_stock_movements" m WHERE m.history_only AND m.note = 'Shopee ' || o.order_sn) AS history_units,
            (SELECT m.note FROM "TD_stock_movements" m WHERE m.activity = 'receive' AND m.note LIKE 'Shopee ' || o.order_sn || ' (%)' ORDER BY m.id LIMIT 1) AS return_note,
            coalesce((SELECT json_agg(json_build_object('status', e.status, 'at', e.received_at) ORDER BY e.received_at)
                        FROM "TD_shopee_emails" e WHERE e.order_sn = o.order_sn), '[]') AS history
       FROM "TD_shopee_orders" o ${w}
      ORDER BY coalesce(o.ordered_at, o.last_email_at) DESC, o.id DESC LIMIT ${limit} OFFSET ${offset}`, params)
  for (const o of rows) { o.returned = returnReason(o.return_note); delete o.return_note }
  await attachMatches(rows)
  res.json({ items: rows, total, cut_since: CUT_SINCE })
})

// ---- which inventory books each order line refers to (read only: stock is not changed) ----
// Series titles are read once a few minutes; books and stock are read fresh for the sets on the page.
const INDEX_TTL = 5 * 60 * 1000
let titles = { at: 0, index: null, pending: null }
async function seriesIndex() {
  if (titles.index && Date.now() - titles.at < INDEX_TTL) return titles.index
  titles.pending ??= query(`SELECT s.id, s.title_jp, s.title_en, s.title_th, count(b.id)::int AS books
                           FROM "MD_book_sets" s LEFT JOIN "MD_books" b ON b.book_set_id = s.id GROUP BY s.id`)
    .then(({ rows }) => { titles = { at: Date.now(), index: titleIndex(rows), pending: null }; return titles.index })
    .catch((e) => { titles.pending = null; throw e })
  return titles.pending
}

async function attachMatches(orders) {
  const index = await seriesIndex()
  const lines = []
  for (const o of orders) {
    for (const it of o.items ?? []) {
      const set = it?.name ? matchSet(it.name, index) : null
      lines.push([it, set])
    }
  }
  const setIds = [...new Set(lines.filter(([, s]) => s).map(([, s]) => String(s.id)))]
  const bySet = new Map()
  if (setIds.length) {
    const { rows } = await query(
      `SELECT b.id, b.book_set_id, b.isbn, b.volume_label, b.cover_url,
              coalesce(sum(i.quantity_on_hand), 0)::int AS quantity,
              string_agg(DISTINCT l.code, ', ' ORDER BY l.code) FILTER (WHERE i.quantity_on_hand > 0) AS locations
         FROM "MD_books" b
         LEFT JOIN "TD_book_inventory" i ON i.book_id = b.id
         LEFT JOIN "MD_locations" l ON l.id = i.location_id
        WHERE b.book_set_id = ANY($1::bigint[])
        GROUP BY b.id ORDER BY b.id`, [setIds])
    for (const b of rows) {
      const k = String(b.book_set_id)
      if (!bySet.has(k)) bySet.set(k, [])
      bySet.get(k).push({ id: b.id, isbn: b.isbn, volume_label: b.volume_label, cover_url: b.cover_url, quantity: b.quantity, locations: b.locations })
    }
  }
  for (const [it, set] of lines) {
    if (!set) { it.match = null; continue }
    const picked = pickBooks(bySet.get(String(set.id)) ?? [], volumesOf(it.name, it.option))
    it.match = { set: { id: set.id, title: set.title_jp || set.title_en || set.title_th }, ...picked }
  }
}

// ---- stock cut from Shopee sales (ตัดสต็อกจากคำสั่ง Shopee) ----
// A book of a sale is cut once it is issued with the note "Shopee <order>" (channel shopee, dated to the order);
// a cut order put back on the shelf gets "Shopee <order> (ยกเลิก | ตีกลับ | ลูกค้าคืน)" (see RETURN_REASONS). No extra tables.
// Orders before CUT_SINCE are never cut (see lib/shopee-cut.js); a sale written down as history_only is not a cut.
const SOLD = ['to_ship', 'confirmed']

const SN = /^[0-9A-Z]{10,20}$/

// GET /api/shopee/stock-cut/:sn — which books the order took, for the stock cut on the Shopee orders page.
// cuttable: a sale from CUT_SINCE on that is confirmed (or was cancelled after a cut and is not put back yet).
router.get('/stock-cut/:sn', async (req, res) => {
  const sn = String(req.params.sn ?? '')
  if (!SN.test(sn)) throw new HttpError(400, 'invalid order number')
  const o = (await query(
    `SELECT o.order_sn, o.direction, o.status, o.ordered_at, o.items,
            (SELECT json_agg(json_build_object('book_id', m.book_id, 'card_id', m.card_id, 'quantity', m.quantity, 'unit_price', m.unit_price, 'at', m.occurred_at) ORDER BY m.id)
               FROM "TD_stock_movements" m WHERE m.activity = 'issue' AND m.note = 'Shopee ' || o.order_sn AND NOT m.history_only) AS cut,
            (SELECT m.note FROM "TD_stock_movements" m WHERE m.activity = 'receive' AND m.note LIKE 'Shopee ' || o.order_sn || ' (%)' ORDER BY m.id LIMIT 1) AS return_note
       FROM "TD_shopee_orders" o WHERE o.order_sn = $1`, [sn])).rows[0]
  if (!o) throw new HttpError(404, 'order not found')
  o.returned = returnReason(o.return_note) // null, or why it was put back
  const reason = o.direction !== 'sale' ? 'purchase'
    : !o.ordered_at || o.ordered_at < cutStart() ? 'before_start'
      : SOLD.includes(o.status) || (o.status === 'cancelled' && o.cut && !o.returned) ? null : 'status'
  const out = { order_sn: o.order_sn, status: o.status, ordered_at: o.ordered_at, since: CUT_SINCE, cuttable: !reason, reason, cut: o.cut ?? [], returned: o.returned, items: [] }
  if (reason) return res.json(out)

  const index = await seriesIndex()
  const lines = (o.items ?? []).map((it) => ({ it, set: it?.name ? matchSet(it.name, index) : null }))
  const setIds = [...new Set(lines.filter((l) => l.set).map((l) => String(l.set.id)))]
  const bySet = new Map()
  if (setIds.length) {
    // stock is null for a book never counted; changed_at is the last time any of its stock rows changed
    const { rows } = await query(
      `SELECT b.id, b.book_set_id, b.volume_label, b.cover_url,
              CASE WHEN count(i.quantity_on_hand) > 0 THEN coalesce(sum(i.quantity_on_hand), 0)::int END AS stock,
              max(i.updated_at) AS changed_at
         FROM "MD_books" b LEFT JOIN "TD_book_inventory" i ON i.book_id = b.id
        WHERE b.book_set_id = ANY($1::bigint[]) GROUP BY b.id ORDER BY b.id`, [setIds])
    for (const b of rows) {
      const k = String(b.book_set_id)
      if (!bySet.has(k)) bySet.set(k, [])
      bySet.get(k).push(b)
    }
  }
  out.items = lines.map(({ it, set }) => ({
    ...suggestLine(it, set, set ? bySet.get(String(set.id)) ?? [] : [], o.ordered_at.toISOString()),
    set: set && { id: set.id, title: set.title_jp || set.title_en || set.title_th },
  }))
  res.json(out)
})

// Body { lines: [{ book_id, quantity, unit_price }] }: issue those copies for the order, dated to the order.
router.post('/stock-cut/:sn', async (req, res) => {
  const sn = String(req.params.sn ?? '')
  if (!SN.test(sn)) throw new HttpError(400, 'invalid order number')
  const raw = req.body?.lines
  if (!Array.isArray(raw) || !raw.length || raw.length > 60) throw new HttpError(400, 'lines must be 1-60 books')
  const lines = raw.map((l) => {
    const quantity = Number(l?.quantity)
    const bookId = Number(l?.book_id)
    if (!Number.isSafeInteger(bookId) || bookId < 1) throw new HttpError(400, 'invalid book')
    if (!Number.isInteger(quantity) || quantity < 1 || quantity > 99) throw new HttpError(400, 'quantity must be 1-99')
    return { bookId, quantity, price: money(l?.unit_price ?? 0, 9999999) }
  })
  if (new Set(lines.map((l) => l.bookId)).size !== lines.length) throw new HttpError(400, 'each book once')
  const out = await tx(async (c) => {
    const order = (await c.query(`SELECT order_sn, direction, status, ordered_at FROM "TD_shopee_orders" WHERE order_sn = $1 FOR UPDATE`, [sn])).rows[0]
    if (!order || order.direction !== 'sale') throw new HttpError(404, 'order not found')
    if (!SOLD.includes(order.status)) throw new HttpError(409, 'order is not a confirmed sale')
    if (!order.ordered_at || order.ordered_at < cutStart()) throw new HttpError(409, 'order is before the stock cut start')
    if ((await c.query(`SELECT 1 FROM "TD_stock_movements" WHERE activity = 'receive' AND note LIKE $1 LIMIT 1`, [cutNote(sn) + ' (%)'])).rowCount) {
      throw new HttpError(409, 'order was put back on the shelf')
    }
    if ((await c.query(`SELECT 1 FROM "TD_stock_movements" WHERE history_only AND note = $1 LIMIT 1`, [cutNote(sn)])).rowCount) {
      throw new HttpError(409, 'order is recorded as history')
    }
    // a book already issued for this order is not issued again (the rest of the order may still be cut)
    const done = await c.query(`SELECT 1 FROM "TD_stock_movements" WHERE activity = 'issue' AND note = $1 AND book_id = ANY($2::bigint[]) LIMIT 1`,
      [cutNote(sn), lines.map((l) => l.bookId)])
    if (done.rowCount) throw new HttpError(409, 'book already cut for this order')
    const issued = []
    for (const l of lines) {
      // shelves holding the book, most copies first; a never-counted book has no stock to cut
      const shelves = (await c.query(
        `SELECT id, location_id, quantity_on_hand AS q FROM "TD_book_inventory"
          WHERE book_id = $1 AND coalesce(quantity_on_hand, 0) > 0 ORDER BY quantity_on_hand DESC, id FOR UPDATE`, [l.bookId])).rows
      const have = shelves.reduce((s, r) => s + r.q, 0)
      if (have < l.quantity) throw new HttpError(409, `not enough stock for book ${l.bookId} (${have} left)`)
      let left = l.quantity
      for (const s of shelves) {
        if (!left) break
        const take = Math.min(left, s.q)
        await c.query('UPDATE "TD_book_inventory" SET quantity_on_hand = quantity_on_hand - $1, updated_at = now() WHERE id = $2', [take, s.id])
        await c.query(
          `INSERT INTO "TD_stock_movements" (activity, book_id, quantity, from_location_id, unit_price, purpose, note, operator, issue_channel, occurred_at)
           VALUES ('issue', $1, $2, $3, $4, 'sale', $5, $6, 'shopee', coalesce($7, now()))`,
          [l.bookId, take, s.location_id, l.price, cutNote(sn), req.user.name, order.ordered_at])
        left -= take
      }
      issued.push({ book_id: l.bookId, quantity: l.quantity })
    }
    return { order_sn: sn, issued }
  })
  res.status(201).json(out)
})

// A cut order put back on the shelf, all of it, each copy where it came from (cards back on the card).
// Body { reason }: 'cancelled' (Shopee cancelled it after the cut: the default for a cancelled order),
// 'bounced' (the parcel came back undelivered) or 'customer' (the buyer sent it back). Once per order.
router.post('/stock-cut/:sn/return', async (req, res) => {
  const sn = String(req.params.sn ?? '')
  if (!SN.test(sn)) throw new HttpError(400, 'invalid order number')
  const out = await tx(async (c) => {
    const order = (await c.query(`SELECT status FROM "TD_shopee_orders" WHERE order_sn = $1 FOR UPDATE`, [sn])).rows[0]
    if (!order) throw new HttpError(404, 'order not found')
    const reason = req.body?.reason ?? (order.status === 'cancelled' ? 'cancelled' : null)
    if (!Object.hasOwn(RETURN_REASONS, reason ?? '')) throw new HttpError(400, 'reason must be cancelled, bounced or customer')
    if (reason === 'cancelled' && order.status !== 'cancelled') throw new HttpError(409, 'order is not cancelled')
    if ((await c.query(`SELECT 1 FROM "TD_stock_movements" WHERE activity = 'receive' AND note LIKE $1 LIMIT 1`, [cutNote(sn) + ' (%)'])).rowCount) {
      throw new HttpError(409, 'already returned')
    }
    // history_only issues never left the shelf count, so there is nothing to put back for them
    // books and cards issued for the order (a card is issued by hand on the card issue page with the same note)
    const cut = (await c.query(
      `SELECT book_id, card_id, from_location_id, quantity FROM "TD_stock_movements"
        WHERE activity = 'issue' AND note = $1 AND NOT history_only AND (book_id IS NOT NULL OR card_id IS NOT NULL) ORDER BY id`, [cutNote(sn)])).rows
    if (!cut.length) throw new HttpError(409, 'order was not cut')
    const note = returnNote(sn, reason)
    for (const m of cut) {
      if (m.card_id) { // a card's stock is on the card itself
        await c.query('UPDATE "MD_cards" SET quantity_on_hand = coalesce(quantity_on_hand, 0) + $1, updated_at = now() WHERE id = $2', [m.quantity, m.card_id])
        await c.query(
          `INSERT INTO "TD_stock_movements" (activity, card_id, quantity, to_location_id, note, operator) VALUES ('receive', $1, $2, $3, $4, $5)`,
          [m.card_id, m.quantity, m.from_location_id, note, req.user.name])
        continue
      }
      const row = (await c.query(
        `SELECT id FROM "TD_book_inventory" WHERE book_id = $1 AND location_id IS NOT DISTINCT FROM $2 ORDER BY id LIMIT 1 FOR UPDATE`, [m.book_id, m.from_location_id])).rows[0]
      if (row) await c.query('UPDATE "TD_book_inventory" SET quantity_on_hand = coalesce(quantity_on_hand, 0) + $1, updated_at = now() WHERE id = $2', [m.quantity, row.id])
      else await c.query('INSERT INTO "TD_book_inventory" (book_id, location_id, quantity_on_hand) VALUES ($1, $2, $3)', [m.book_id, m.from_location_id, m.quantity])
      await c.query(
        `INSERT INTO "TD_stock_movements" (activity, book_id, quantity, to_location_id, note, operator) VALUES ('receive', $1, $2, $3, $4, $5)`,
        [m.book_id, m.quantity, m.from_location_id, note, req.user.name])
    }
    return { order_sn: sn, reason, returned: cut.reduce((s, m) => s + m.quantity, 0) }
  })
  res.json(out)
})

// ---- Shopee sales report (รายงานยอดขาย Shopee): read from the orders, stock is not involved ----
// Sales = item price × quantity of every sale that was not cancelled, by order month (Thai time).
const REPORT_CARD = /การ์ด|pok[eé]mon card|trading card/i
const plainName = (s) => String(s ?? '').replace(/^\s*[[(][^\])]*[\])]\s*/, '').trim()
router.get('/report', async (req, res) => {
  const year = Number(req.query.year)
  const byYear = Number.isInteger(year) && year >= 2000 && year <= 2100
  const params = byYear ? [year] : []
  const yearSql = byYear ? `AND extract(year FROM ${ORDER_TIME}) = $1` : ''
  const months = (await query(
    `SELECT to_char(${ORDER_TIME}, 'YYYY-MM') AS month,
            count(*) FILTER (WHERE status <> 'cancelled')::int AS orders,
            count(*) FILTER (WHERE status = 'cancelled')::int AS cancelled,
            coalesce(sum(units) FILTER (WHERE status <> 'cancelled'), 0)::int AS units,
            coalesce(sum(baht) FILTER (WHERE status <> 'cancelled'), 0)::float AS baht
       FROM (SELECT o.*, (SELECT sum((it->>'quantity')::int) FROM jsonb_array_elements(o.items) it) AS units,
                         (SELECT sum((it->>'price')::numeric * (it->>'quantity')::int) FROM jsonb_array_elements(o.items) it) AS baht
               FROM "TD_shopee_orders" o WHERE direction = 'sale') x
      WHERE true ${yearSql} GROUP BY 1 ORDER BY 1`, params)).rows
  const years = (await query(
    `SELECT DISTINCT extract(year FROM ${ORDER_TIME})::int AS y FROM "TD_shopee_orders" WHERE direction = 'sale' ORDER BY 1 DESC`)).rows.map((r) => r.y)

  // what sold: book lines grouped by the series they match, cards and the rest by listing name
  const { rows: orders } = await query(
    `SELECT order_sn, items FROM "TD_shopee_orders" WHERE direction = 'sale' AND status <> 'cancelled' ${yearSql}`, params)
  const index = await seriesIndex()
  const groups = new Map()
  const kinds = { books: { units: 0, baht: 0 }, cards: { units: 0, baht: 0 }, other: { units: 0, baht: 0 } }
  for (const o of orders) {
    for (const it of o.items ?? []) {
      const units = Number(it.quantity) || 0
      const baht = (Number(it.price) || 0) * units
      const card = REPORT_CARD.test(it.name ?? '')
      const set = card || !it.name ? null : matchSet(it.name, index)
      const kind = card ? 'cards' : set ? 'books' : 'other'
      kinds[kind].units += units
      kinds[kind].baht += baht
      const key = set ? 'set:' + set.id : kind + ':' + plainName(it.name).slice(0, 80).toLowerCase()
      const g = groups.get(key) ?? { kind, set_id: set?.id ?? null, title_jp: set?.title_jp ?? null, title_en: set?.title_en ?? null, title_th: set?.title_th ?? null,
        title: set ? null : plainName(it.name).slice(0, 120), units: 0, baht: 0, orders: new Set() }
      g.units += units
      g.baht += baht
      g.orders.add(o.order_sn)
      groups.set(key, g)
    }
  }
  const top = [...groups.values()].map((g) => ({ ...g, orders: g.orders.size, baht: Math.round(g.baht * 100) / 100 }))
    .sort((a, b) => b.baht - a.baht || b.units - a.units).slice(0, 20)
  res.json({ year: byYear ? year : null, years, months, kinds, top })
})
