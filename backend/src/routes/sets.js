import { numeric, text } from '../lib/validation.js'
import { Router } from 'express'
import { query, tx } from '../db.js'
import { HttpError, toId } from '../lib/http.js'
import { statusSql, stockList, summaryOf } from '../lib/stock.js'

export const router = Router()

// A "set" on the frontend is one sellable listing (name, volume range, number of sets in stock).
// Covers come from the books linked to the listing.
const SETS_BASE = `
  SELECT id, title, title_jp, title_en, title_th, volume_range, covers, quantity, ${statusSql('quantity')} AS status
  FROM (
    SELECT l.id, coalesce(l.title, bs.title_en, bs.title_th, bs.title_jp) AS title,
           bs.title_jp, bs.title_en, bs.title_th,
           coalesce(l.volume_range_label, '') AS volume_range, l.quantity_on_hand AS quantity,
           ARRAY(SELECT b.cover_url FROM "MD_book_set_listing_books" lb JOIN "MD_books" b ON b.id = lb.book_id
                  WHERE lb.listing_id = l.id AND b.cover_url IS NOT NULL ORDER BY b.volume_label, b.id LIMIT 8) AS covers
    FROM "MD_book_set_listings" l JOIN "MD_book_sets" bs ON bs.id = l.book_set_id
  ) s`

router.get('/summary', async (_req, res) => res.json(await summaryOf(SETS_BASE)))

router.get('/', async (req, res) => {
  res.json(await stockList(req, {
    base: SETS_BASE,
    search: (p) => `title ILIKE ${p} OR volume_range ILIKE ${p}`,
    orders: { latest: 'id DESC', title: 'title, id', quantity: 'quantity ASC NULLS FIRST, id' },
  }))
})

router.post('/', async (req, res) => {
  const title = text(req.body?.title, 120)
  const range = text(req.body?.volume_range)
  const quantity = numeric(req.body?.quantity ?? 0)
  if (!title || title.length > 120) throw new HttpError(400, 'title required (max 120 characters)')
  if (!Number.isInteger(quantity) || quantity < 0 || quantity > 2147483647) throw new HttpError(400, 'quantity must be a whole number >= 0')
  const id = await tx(async (c) => {
    // attach to the existing series whose name the title starts with, otherwise start a new one
    let setId = (await c.query(
      `SELECT id FROM "MD_book_sets" WHERE title_en IS NOT NULL AND starts_with(lower($1), lower(title_en)) ORDER BY length(title_en) DESC, id LIMIT 1`, [title],
    )).rows[0]?.id
    setId ??= (await c.query('INSERT INTO "MD_book_sets" (title_en) VALUES ($1) RETURNING id', [title])).rows[0].id
    return (await c.query(
      `INSERT INTO "MD_book_set_listings" (book_set_id, channel, title, volume_range_label, quantity_on_hand) VALUES ($1, 'manual', $2, $3, $4) RETURNING id`,
      [setId, title, range || null, quantity],
    )).rows[0].id
  })
  res.status(201).json((await query(`SELECT * FROM (${SETS_BASE}) x WHERE id = $1`, [id])).rows[0])
})

router.delete('/:id', async (req, res) => {
  const id = toId(req.params.id)
  const n = await tx(async (c) => {
    await c.query('DELETE FROM "TD_stock_movements" WHERE book_set_listing_id = $1', [id])
    await c.query('DELETE FROM "MD_book_set_listing_books" WHERE listing_id = $1', [id])
    return (await c.query('DELETE FROM "MD_book_set_listings" WHERE id = $1', [id])).rowCount
  })
  if (!n) throw new HttpError(404, 'not found')
  res.status(204).end()
})
