import { Router } from 'express'
import { query } from '../db.js'
import { HttpError, likeOf, paging, toId } from '../lib/http.js'
import { CARDS_BASE } from '../lib/inventory-queries.js'
import { text } from '../lib/validation.js'

// Card sets / expansions: list with card counts, the cards of one set, and create / edit / remove.
export const router = Router()

const SET_COLS = `s.id, s.game, s.code, s.name, s.release_year,
  (SELECT count(*)::int FROM "MD_cards" c WHERE c.card_set_id = s.id) AS cards,
  (SELECT sum(c.quantity_on_hand)::int FROM "MD_cards" c WHERE c.card_set_id = s.id) AS quantity,
  (SELECT c.cover_url FROM "MD_cards" c WHERE c.card_set_id = s.id AND c.cover_url <> '' ORDER BY c.id LIMIT 1) AS cover_url`

function fields(body, partial = false) {
  const out = {}
  for (const [k, max] of [['game', 64], ['code', 40], ['name', 120]]) {
    if (body?.[k] === undefined) {
      if (!partial && k !== 'name') throw new HttpError(400, `${k} required`)
      continue
    }
    const v = text(body[k], max)
    if (!v && k !== 'name') throw new HttpError(400, `${k} required`)
    out[k] = v || null
  }
  if (body?.release_year !== undefined) {
    const y = body.release_year === '' || body.release_year === null ? null : Number(body.release_year)
    if (y !== null && !(Number.isInteger(y) && y >= 1900 && y <= 9999)) throw new HttpError(400, 'invalid release_year')
    out.release_year = y
  }
  return out
}
const duplicate = (e) => {
  if (e.code === '23505') throw new HttpError(409, 'set already exists')
  throw e
}
const one = async (id) => (await query(`SELECT ${SET_COLS} FROM "MD_card_sets" s WHERE s.id = $1`, [id])).rows[0]

router.get('/', async (req, res) => {
  const { limit, offset } = paging(req.query, 20)
  const term = String(req.query.search ?? '').trim()
  const params = term ? [likeOf(term)] : []
  const where = term ? `WHERE s.game ILIKE $1 OR s.code ILIKE $1 OR coalesce(s.name, '') ILIKE $1` : ''
  const [count, rows] = await Promise.all([
    query(`SELECT count(*)::int AS total FROM "MD_card_sets" s ${where}`, params),
    query(`SELECT ${SET_COLS} FROM "MD_card_sets" s ${where} ORDER BY lower(s.game), lower(s.code), s.id LIMIT ${limit} OFFSET ${offset}`, params),
  ])
  res.json({ items: rows.rows, total: count.rows[0].total })
})

// every set, for pickers
router.get('/options', async (_req, res) => {
  const { rows } = await query('SELECT id, game, code, name FROM "MD_card_sets" ORDER BY lower(game), lower(code), id')
  res.json(rows)
})

router.get('/:id/cards', async (req, res) => {
  const id = toId(req.params.id)
  const { limit, offset } = paging(req.query, 20)
  const [count, rows] = await Promise.all([
    query(`SELECT count(*)::int AS total FROM (${CARDS_BASE}) x WHERE card_set_id = $1`, [id]),
    query(`SELECT * FROM (${CARDS_BASE}) x WHERE card_set_id = $1 ORDER BY title, id LIMIT ${limit} OFFSET ${offset}`, [id]),
  ])
  res.json({ items: rows.rows, total: count.rows[0].total })
})

router.post('/', async (req, res) => {
  const f = fields(req.body)
  const { rows } = await query(
    'INSERT INTO "MD_card_sets" (game, code, name, release_year) VALUES ($1, $2, $3, $4) RETURNING id',
    [f.game, f.code, f.name ?? null, f.release_year ?? null]).catch(duplicate)
  res.status(201).json(await one(rows[0].id))
})

router.patch('/:id', async (req, res) => {
  const id = toId(req.params.id)
  const f = fields(req.body, true)
  const cols = Object.keys(f)
  if (!cols.length) throw new HttpError(400, 'nothing to change')
  const r = await query(`UPDATE "MD_card_sets" SET ${cols.map((k, i) => `${k} = $${i + 2}`).join(', ')} WHERE id = $1`,
    [id, ...cols.map((k) => f[k])]).catch(duplicate)
  if (!r.rowCount) throw new HttpError(404, 'not found')
  res.json(await one(id))
})

router.delete('/:id', async (req, res) => {
  const r = await query('DELETE FROM "MD_card_sets" WHERE id = $1', [toId(req.params.id)])
  if (!r.rowCount) throw new HttpError(404, 'not found')
  res.status(204).end()
})
