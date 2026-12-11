import { Router } from 'express'
import { query, tx } from '../db.js'
import { OPERATOR } from '../config.js'
import { HttpError, toId } from '../lib/http.js'
import { newReceipt } from '../lib/receipts.js'
import { statusSql, stockList } from '../lib/stock.js'

export const router = Router()

export const CARDS_BASE = `
  SELECT id, title, subtitle, categories, cover_url, price, location_id, location_code, quantity, ${statusSql('quantity')} AS status
  FROM (
    SELECT c.id, c.title, c.subtitle, c.categories, c.cover_url, c.price_thb AS price, c.location_id, l.code AS location_code, c.quantity_on_hand AS quantity
    FROM cards c LEFT JOIN locations l ON l.id = c.location_id
  ) c`

router.get('/', async (req, res) => {
  res.json(await stockList(req, {
    base: CARDS_BASE,
    search: (p) => `title ILIKE ${p} OR coalesce(subtitle, '') ILIKE ${p} OR array_to_string(categories, ' ') ILIKE ${p}`,
    orders: { latest: 'id DESC', title: 'title, id', quantity: 'quantity ASC NULLS FIRST, id' },
  }))
})

// ---- receiving: confirm a cart (one transaction, one receipt) ----
// items: [{ card_id | new_card: { title, subtitle, cover_url }, quantity, cost_price, sell_price, location_id|null }]
router.post('/receive', async (req, res) => {
  const items = req.body?.items
  if (!Array.isArray(items) || !items.length || items.length > 200) throw new HttpError(400, 'items required (1-200)')
  const clean = items.map((it, n) => {
    const quantity = Number(it.quantity), cost = Number(it.cost_price), price = Number(it.sell_price)
    if (!Number.isInteger(quantity) || quantity < 1 || quantity > 9999) throw new HttpError(400, `item ${n + 1}: quantity must be 1-9999`)
    if (!(cost >= 0) || !(price > 0)) throw new HttpError(400, `item ${n + 1}: invalid cost or sell price`)
    const title = String(it.new_card?.title ?? '').trim()
    if (it.card_id == null && !title) throw new HttpError(400, `item ${n + 1}: card_id or new_card.title required`)
    if (title.length > 150) throw new HttpError(400, `item ${n + 1}: title too long`)
    const loc = it.location_id === '' || it.location_id == null ? null : toId(it.location_id)
    return { id: it.card_id == null ? null : toId(it.card_id), nc: it.new_card ?? null, title, quantity, cost, price, loc }
  })

  const out = await tx(async (c) => {
    await c.query('SELECT pg_advisory_xact_lock(7001)')
    const { no, id: receiptId } = await newReceipt(c, OPERATOR)
    let units = 0, totalCost = 0, newCards = 0, priceChanges = 0
    for (const it of clean) {
      let id = it.id, oldPrice = null
      if (id != null) {
        const row = (await c.query('SELECT id, price_thb FROM cards WHERE id = $1 FOR UPDATE', [id])).rows[0]
        if (!row) throw new HttpError(404, `card ${id} not found`)
        oldPrice = row.price_thb
      } else {
        id = (await c.query(
          `INSERT INTO cards (title, subtitle, categories, cover_url, quantity_on_hand) VALUES ($1, $2, '{}', $3, 0) RETURNING id`,
          [it.title, String(it.nc.subtitle ?? '').trim() || null, String(it.nc.cover_url ?? '').trim() || null])).rows[0].id
        newCards++
      }
      await c.query('INSERT INTO stock_receipt_items (receipt_id, card_id, location_id, quantity, cost_price) VALUES ($1,$2,$3,$4,$5)', [receiptId, id, it.loc, it.quantity, it.cost])
      // a card lives on one shelf: a chosen shelf moves it, otherwise it stays where it is
      const row = (await c.query(
        `UPDATE cards SET quantity_on_hand = coalesce(quantity_on_hand, 0) + $1, price_thb = $2, location_id = coalesce($3, location_id), updated_at = now()
          WHERE id = $4 RETURNING location_id`, [it.quantity, it.price, it.loc, id])).rows[0]
      await c.query(
        `INSERT INTO stock_movements (activity, card_id, quantity, to_location_id, receipt_id, note, operator) VALUES ('receive', $1, $2, $3, $4, $5, $6)`,
        [id, it.quantity, row.location_id, receiptId, `รับเข้าการ์ด ${no}`, OPERATOR])
      if (oldPrice != null && Number(oldPrice) !== it.price) priceChanges++
      units += it.quantity
      totalCost += it.quantity * it.cost
    }
    return { receipt_no: no, titles: clean.length, units, total_cost: Math.round(totalCost * 100) / 100, new_cards: newCards, price_changes: priceChanges }
  })
  res.status(201).json(out)
})

// ---- issuing ----
const PURPOSES = ['sale', 'use', 'other']
router.post('/issue', async (req, res) => {
  const { card_id, quantity: q, unit_price: p, purpose, note } = req.body ?? {}
  const quantity = Number(q), price = Number(p)
  if (!Number.isInteger(quantity) || quantity < 1 || quantity > 9999) throw new HttpError(400, 'quantity must be 1-9999')
  if (!(price >= 0)) throw new HttpError(400, 'invalid price')
  if (!PURPOSES.includes(purpose)) throw new HttpError(400, 'invalid purpose')
  const text = String(note ?? '').trim()
  if (text.length > 100) throw new HttpError(400, 'note too long')
  const out = await tx(async (c) => {
    const card = (await c.query('SELECT id, location_id, quantity_on_hand FROM cards WHERE id = $1 FOR UPDATE', [toId(card_id)])).rows[0]
    if (!card) throw new HttpError(404, 'card not found')
    if ((card.quantity_on_hand ?? 0) < quantity) throw new HttpError(409, `not enough stock (${card.quantity_on_hand ?? 0} left)`)
    const left = (await c.query('UPDATE cards SET quantity_on_hand = quantity_on_hand - $1, updated_at = now() WHERE id = $2 RETURNING quantity_on_hand', [quantity, card.id])).rows[0].quantity_on_hand
    await c.query(
      `INSERT INTO stock_movements (activity, card_id, quantity, from_location_id, unit_price, purpose, note, operator) VALUES ('issue', $1, $2, $3, $4, $5, $6, $7)`,
      [card.id, quantity, card.location_id, price, purpose, text || null, OPERATOR])
    return { card_id: card.id, issued: quantity, left }
  })
  res.status(201).json(out)
})

router.get('/issues/recent', async (req, res) => {
  const limit = Math.min(50, Math.max(1, parseInt(req.query.limit, 10) || 5))
  const { rows } = await query(
    `SELECT m.id, m.occurred_at AS at, m.quantity, m.unit_price, m.purpose, coalesce(m.operator, '') AS operator, c.cover_url, c.title
       FROM stock_movements m JOIN cards c ON c.id = m.card_id
      WHERE m.activity = 'issue' ORDER BY m.occurred_at DESC, m.id DESC LIMIT $1`, [limit])
  res.json({ items: rows })
})

router.delete('/:id', async (req, res) => {
  const id = toId(req.params.id)
  await query('DELETE FROM stock_movements WHERE card_id = $1', [id])
  await query('DELETE FROM stock_receipt_items WHERE card_id = $1', [id])
  const r = await query('DELETE FROM cards WHERE id = $1', [id])
  if (!r.rowCount) throw new HttpError(404, 'not found')
  res.status(204).end()
})
