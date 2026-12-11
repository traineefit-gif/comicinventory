import { Router } from 'express'
import { query } from '../db.js'
import { HttpError, likeOf, paging, toId } from '../lib/http.js'

export const router = Router()

const STATES = ['active', 'inactive', 'empty']
const ZONES = ['มังงะ', 'การ์ดเกม'] // zones a NEW shelf can have
const PREFIX = { 'มังงะ': 'B', 'การ์ดเกม': 'C' } // code = <prefix>-<floor><shelf no>, e.g. B-101, C-101
const whole = (v, max) => { const n = Number(v); return Number.isInteger(n) && n >= 1 && n <= max ? n : null }

router.get('/summary', async (req, res) => {
  const zp = ZONES.includes(req.query.zone) ? [req.query.zone] : []
  const { rows } = await query(
    `SELECT count(*)::int AS total,
            count(*) FILTER (WHERE status = 'active')::int AS active,
            count(*) FILTER (WHERE status = 'inactive')::int AS inactive,
            count(*) FILTER (WHERE status = 'empty')::int AS empty
       FROM v_locations_status ${zp.length ? 'WHERE zone = $1' : ''}`, zp,
  )
  res.json(rows[0])
})

router.get('/', async (req, res) => {
  const { limit, offset } = paging(req.query, 12)
  const where = []
  const params = []
  const term = String(req.query.search ?? '').trim()
  if (term) { params.push(likeOf(term)); where.push(`(code ILIKE $${params.length} OR coalesce(zone, '') ILIKE $${params.length})`) }
  if (ZONES.includes(req.query.zone)) { params.push(req.query.zone); where.push(`zone = $${params.length}`) }
  if (STATES.includes(req.query.status)) { params.push(req.query.status); where.push(`status = $${params.length}`) }
  const w = where.length ? 'WHERE ' + where.join(' AND ') : ''
  const order = req.query.sort === 'latest' ? 'id DESC' : 'code'
  const total = (await query(`SELECT count(*)::int AS n FROM v_locations_status ${w}`, params)).rows[0].n
  const { rows } = await query(
    `SELECT id, code, coalesce(zone, '') AS zone, status, floor FROM v_locations_status ${w} ORDER BY ${order} LIMIT ${limit} OFFSET ${offset}`, params,
  )
  res.json({ items: rows, total })
})

// One shelf with what is on it: copies, distinct titles, and the books (latest change first)
router.get('/:id/books', async (req, res) => {
  const id = toId(req.params.id)
  const limit = Math.min(200, Math.max(1, parseInt(req.query.limit, 10) || 6))
  const loc = (await query('SELECT l.id, l.code, coalesce(l.zone, \'\') AS zone, l.status, l.floor, capacity FROM v_locations_status l JOIN (SELECT id AS lid, capacity FROM locations) c ON c.lid = l.id WHERE l.id = $1', [id])).rows[0]
  if (!loc) throw new HttpError(404, 'location not found')
  // books (per-shelf stock) and cards (one shelf each) side by side
  const ON_SHELF = `
    SELECT 'book' AS kind, b.id, b.isbn, b.cover_url, b.volume_label, i.quantity_on_hand AS quantity, i.updated_at,
           coalesce(nullif(b.title_en, ''), nullif(b.title_th, ''), nullif(b.title_jp, ''), bs.title_en) AS title,
           coalesce(nullif(b.title_jp, ''), bs.title_jp) AS title_jp, coalesce(nullif(b.title_en, ''), bs.title_en) AS title_en, coalesce(nullif(b.title_th, ''), bs.title_th) AS title_th
      FROM book_inventory i JOIN books b ON b.id = i.book_id LEFT JOIN book_sets bs ON bs.id = b.book_set_id
     WHERE i.location_id = $1 AND coalesce(i.quantity_on_hand, 0) > 0
    UNION ALL
    SELECT 'card', c.id, NULL, c.cover_url, NULL, c.quantity_on_hand, c.updated_at, c.title, NULL, NULL, NULL
      FROM cards c WHERE c.location_id = $1 AND coalesce(c.quantity_on_hand, 0) > 0`
  const sums = (await query(`SELECT coalesce(sum(quantity), 0)::int AS copies, count(*)::int AS titles FROM (${ON_SHELF}) x`, [id])).rows[0]
  const { rows } = await query(`SELECT * FROM (${ON_SHELF}) x ORDER BY updated_at DESC, id DESC LIMIT $2`, [id, limit])
  res.json({ location: loc, ...sums, items: rows })
})

// change a shelf: capacity (copies), the building floor and/or in use / not in use ("empty" is worked out from the stock, never stored). A floor change also rewrites the code (B-<floor><shelf>, C-<floor><shelf>).
router.patch('/:id', async (req, res) => {
  const id = toId(req.params.id)
  const body = req.body ?? {}
  const capacity = body.capacity === undefined ? null : Number(body.capacity)
  if (capacity !== null && (!Number.isInteger(capacity) || capacity < 1 || capacity > 9999)) throw new HttpError(400, 'capacity must be a whole number 1-9999')
  const floor = body.floor === undefined ? null : whole(body.floor, 99)
  if (body.floor !== undefined && floor == null) throw new HttpError(400, 'floor must be a whole number 1-99')
  const status = body.status === undefined ? null : body.status
  if (status !== null && !['active', 'inactive'].includes(status)) throw new HttpError(400, 'status must be active or inactive')
  if (capacity === null && floor === null && status === null) throw new HttpError(400, 'nothing to change')

  const row = (await query('SELECT code FROM locations WHERE id = $1', [id])).rows[0]
  if (!row) throw new HttpError(404, 'location not found')
  let code = row.code
  if (floor !== null) {
    const m = row.code.match(/^([BC])-(\d{1,2})(\d{2})$/) // keep the prefix and the shelf number; legacy codes stay as they are
    if (m) code = `${m[1]}-${floor}${m[3]}`
  }
  const r = await query(
    `UPDATE locations SET capacity = coalesce($1, capacity), floor = coalesce($2, floor), code = $3, status = coalesce($5, status) WHERE id = $4 RETURNING id, code, floor, capacity`,
    [capacity, floor, code, id, status])
  const shown = (await query('SELECT status FROM v_locations_status WHERE id = $1', [id])).rows[0].status // active / inactive / empty
  res.json({ ...r.rows[0], status: shown })
})

router.post('/', async (req, res) => {
  const zone = String(req.body?.zone ?? '').trim()
  if (!ZONES.includes(zone)) throw new HttpError(400, 'zone must be one of: ' + ZONES.join(', '))
  const floor = whole(req.body?.floor, 99)
  if (floor == null) throw new HttpError(400, 'floor must be a whole number 1-99')
  const shelf = whole(req.body?.shelf_no, 99)
  if (shelf == null) throw new HttpError(400, 'shelf_no must be a whole number 1-99')
  const code = `${PREFIX[zone]}-${floor}${String(shelf).padStart(2, '0')}`
  const status = req.body?.status ?? 'active'
  const capacity = req.body?.capacity == null || req.body.capacity === '' ? 100 : Number(req.body.capacity)
  if (!Number.isInteger(capacity) || capacity < 1 || capacity > 9999) throw new HttpError(400, 'capacity must be a whole number 1-9999')
  if (!code || code.length > 20) throw new HttpError(400, 'code required (max 20 characters)')
  if (!STATES.includes(status)) throw new HttpError(400, 'invalid status')
  // "empty" is derived from stock, so it is stored as active
  const created = (await query(
    `INSERT INTO locations (code, zone, status, capacity, floor) VALUES ($1, $2, $3, $4, $5) RETURNING id`, [code, zone, status === 'inactive' ? 'inactive' : 'active', capacity, floor],
  )).rows[0]
  const { rows } = await query(`SELECT id, code, coalesce(zone, '') AS zone, status, floor FROM v_locations_status WHERE id = $1`, [created.id])
  res.status(201).json(rows[0])
})

router.delete('/:id', async (req, res) => {
  const r = await query('DELETE FROM locations WHERE id = $1', [toId(req.params.id)])
  if (!r.rowCount) throw new HttpError(404, 'not found')
  res.status(204).end()
})
