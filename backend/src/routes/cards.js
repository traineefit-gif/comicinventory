import { coverUrl, issueFields, money, receiptItems, text } from '../lib/validation.js'
import { logDeletion } from '../lib/deletion-log.js'
import { archiveItem } from '../lib/item-archive.js'
import { Router } from 'express'
import { query, tx } from '../db.js'
import { HttpError, toId } from '../lib/http.js'
import { newReceipt } from '../lib/receipts.js'
import { CARDS_BASE } from '../lib/inventory-queries.js'
import { stockList } from '../lib/stock.js'

export const router = Router()
router.get('/', async (req, res) => {
  res.json(await stockList(req, {
    base: CARDS_BASE,
    search: (p) => `title ILIKE ${p} OR coalesce(subtitle, '') ILIKE ${p} OR array_to_string(categories, ' ') ILIKE ${p} OR card_code ILIKE ${p}
      OR coalesce(set_code, '') ILIKE ${p} OR coalesce(set_name, '') ILIKE ${p} OR coalesce(ean13, '') ILIKE ${p} OR coalesce(product_code, '') ILIKE ${p}`,
    orders: { latest: 'id DESC', title: 'title, id', quantity: 'quantity ASC NULLS FIRST, id' },
  }))
})

function photoBytes(value) {
  if (!value) return null
  if (typeof value !== 'string' || value.length > 120_000 || value.length % 4 ||
      !/^[A-Za-z0-9+/]+={0,2}$/.test(value)) throw new HttpError(400, 'invalid card image')
  const bytes = Buffer.from(value, 'base64')
  if (bytes.length < 5 || bytes[0] !== 255 || bytes[1] !== 216 || bytes[2] !== 255 ||
      bytes.at(-2) !== 255 || bytes.at(-1) !== 217) throw new HttpError(400, 'invalid card image')
  return bytes
}

const PRODUCT_TYPES = ['single', 'box', 'pack']
const FINISHES = ['normal', 'foil']
const CONDITIONS = ['NM', 'LP', 'MP', 'HP']
const EAN13 = /^[0-9]{13}$/
const oneOf = (value, allowed, message) => {
  if (value == null || value === '') return null
  if (!allowed.includes(value)) throw new HttpError(400, message)
  return value
}

// a sealed box / pack carries an EAN-13 and how many packs (box) or cards (pack) it holds;
// a single card carries its finish and condition
function productFields(value) {
  const type = oneOf(value.product_type, PRODUCT_TYPES, 'invalid product type') ?? 'single'
  if (type === 'single') {
    return { type, ean13: null, unitsPer: null, productCode: null,
      finish: oneOf(value.finish, FINISHES, 'invalid card finish'), condition: oneOf(value.condition, CONDITIONS, 'invalid card condition') }
  }
  const ean13 = text(value.ean13, 13)
  if (!EAN13.test(ean13)) throw new HttpError(400, 'ean13 must be 13 digits')
  const units = value.units_per == null || value.units_per === '' ? null : Number(value.units_per)
  if (units != null && (!Number.isInteger(units) || units < 1 || units > 10000)) throw new HttpError(400, 'invalid units per product')
  return { type, ean13, unitsPer: units, productCode: text(value.product_code, 40) || null, finish: null, condition: null }
}

function hpOf(value) {
  if (value == null || value === '') return null
  const hp = Number(value)
  if (!Number.isInteger(hp) || hp < 1 || hp > 99999) throw new HttpError(400, 'invalid card hp')
  return hp
}

function collectionFields(value) {
  if (value == null) return null
  if (typeof value !== 'object' || Array.isArray(value)) throw new HttpError(400, 'invalid card collection details')
  return {
    ...productFields(value),
    nameTh: text(value.name_th, 150) || null, nameEn: text(value.name_en, 150) || null,
    nameJp: text(value.name_jp, 150) || null, category: text(value.category, 64),
    set: text(value.set_name, 80) || null, setCode: text(value.set_code, 40) || null, number: text(value.card_number, 40) || null,
    hp: hpOf(value.hp), illustrator: text(value.illustrator, 80) || null,
    rarity: text(value.rarity, 48) || null, language: text(value.language, 48) || null, photo: photoBytes(value.photo),
  }
}

function assessmentFields(value) {
  if (value == null) return null
  if (typeof value !== 'object' || Array.isArray(value)) throw new HttpError(400, 'invalid card price assessment')
  const amount = value => value == null ? null : money(value)
  const sources = value.sources ?? []
  if (!Array.isArray(sources) || sources.length > 10) throw new HttpError(400, 'invalid price sources')
  const references = sources.map(item => {
    const name = text(item?.name, 80)
    if (!name) throw new HttpError(400, 'invalid price source')
    return { name, link: coverUrl(item?.url) }
  })
  const low = amount(value.low), high = amount(value.high)
  if (low != null && high != null && low > high) throw new HttpError(400, 'invalid assessment range')
  return { low, high, references, fast: amount(value.fast), mid: amount(value.mid),
    highSuggestion: amount(value.suggest_high), note: text(value.note, 500) || null }
}

// a box / pack by its barcode: { found, card }
router.get('/ean/:code', async (req, res) => {
  const code = String(req.params.code ?? '')
  if (!EAN13.test(code)) throw new HttpError(400, 'ean13 must be 13 digits')
  const { rows } = await query(`SELECT * FROM (${CARDS_BASE}) x WHERE ean13 = $1`, [code]).catch(error => {
    if (error.code === '42703') throw new HttpError(503, 'card collection migration required')
    throw error
  })
  res.json({ found: !!rows[0], card: rows[0] ?? null })
})

router.get('/:id/image', async (req, res) => {
  const { rows } = await query('SELECT photo_jpeg FROM "MD_cards" WHERE id = $1', [toId(req.params.id)])
  if (!rows[0]?.photo_jpeg) throw new HttpError(404, 'card image not found')
  res.type('image/jpeg').send(rows[0].photo_jpeg)
})

// ---- receiving: confirm a cart (one transaction, one receipt) ----
// items: [{ card_id | new_card: { title, subtitle, cover_url, card_set_id, collection: { ...details, product_type, ean13, units_per, finish, condition } }, quantity, cost_price, sell_price, location_id|null }]
router.post('/receive', async (req, res) => {
  const clean = receiptItems(req.body, 'card', (it) => {
    const id = it.card_id == null ? null : toId(it.card_id)
    const title = text(it.new_card?.title, 150)
    if (!id && !title) throw new HttpError(400, 'card_id or new_card.title required')
    return {
      id, title, subtitle: text(it.new_card?.subtitle) || null, cover: coverUrl(it.new_card?.cover_url),
      setId: id || it.new_card?.card_set_id == null || it.new_card.card_set_id === '' ? null : toId(it.new_card.card_set_id),
      collection: id ? null : collectionFields(it.new_card?.collection), assessment: assessmentFields(it.assessment),
    }
  })

  const out = await tx(async (c) => {
    const { no, id: receiptId } = await newReceipt(c, req.user.name, clean)
    let units = 0, totalCost = 0, newCards = 0, priceChanges = 0
    const cardCodes = new Set()
    for (const it of clean) {
      let id = it.id, oldPrice = null, name = it.title
      const details = it.collection
      if (!id && details?.ean13) { // a box / pack already registered under this barcode
        id = (await c.query('SELECT id FROM "MD_cards" WHERE ean13 = $1', [details.ean13])).rows[0]?.id ?? null
      }
      if (!id && details?.type === 'single' && details.category && (details.set || details.setCode) && details.number && details.language && details.rarity) {
        const { rows } = await c.query(
          `SELECT id FROM "MD_cards" WHERE lower(title) = lower($1) AND EXISTS
             (SELECT 1 FROM unnest(categories) AS cat WHERE lower(cat) = lower($2))
             AND lower(coalesce(set_name, '')) = lower($3) AND lower(coalesce(set_code, '')) = lower($9) AND lower(card_number) = lower($4) AND lower(language) = lower($5)
             AND lower(rarity) = lower($6) AND product_type = 'single'
             AND finish IS NOT DISTINCT FROM $7 AND card_condition IS NOT DISTINCT FROM $8 LIMIT 2`,
          [name, details.category, details.set ?? '', details.number, details.language, details.rarity, details.finish, details.condition, details.setCode ?? ''])
        if (rows.length > 1) throw new HttpError(409, 'multiple matching cards')
        id = rows[0]?.id ?? null
      }
      if (id != null) {
        const row = (await c.query('SELECT id, title, price_thb FROM "MD_cards" WHERE id = $1 FOR UPDATE', [id])).rows[0]
        if (!row) throw new HttpError(404, `card ${id} not found`)
        oldPrice = row.price_thb
        name = row.title
      } else if (details) {
        id = (await c.query(
          `INSERT INTO "MD_cards" (title, subtitle, categories, cover_url, quantity_on_hand, name_th, name_en, name_jp,
             set_name, card_number, rarity, language, photo_jpeg, product_type, ean13, units_per, finish, card_condition,
             set_code, hp, illustrator, product_code)
           VALUES ($1, $2, $3, $4, 0, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, $18, $19, $20, $21) RETURNING id`,
          [name, it.subtitle, details.category ? [details.category] : [], it.cover, details.nameTh, details.nameEn,
            details.nameJp, details.set, details.number, details.rarity, details.language, details.photo,
            details.type, details.ean13, details.unitsPer, details.finish, details.condition,
            details.setCode, details.hp, details.illustrator, details.productCode])).rows[0].id
        if (details.photo && !it.cover) await c.query('UPDATE "MD_cards" SET cover_url = $1 WHERE id = $2', ['/api/cards/' + id + '/image', id])
        if (it.setId) await c.query('UPDATE "MD_cards" SET card_set_id = $1 WHERE id = $2', [it.setId, id])
        newCards++
      } else {
        id = (await c.query(
          `INSERT INTO "MD_cards" (title, subtitle, categories, cover_url, quantity_on_hand, card_set_id) VALUES ($1, $2, '{}', $3, 0, $4) RETURNING id`,
          [it.title, it.subtitle, it.cover, it.setId])).rows[0].id
        newCards++
      }
      const receiptItem = await c.query(
        'INSERT INTO "TD_stock_receipt_items" (receipt_id, card_id, location_id, quantity, cost_price) VALUES ($1,$2,$3,$4,$5) RETURNING id',
        [receiptId, id, it.loc, it.quantity, it.cost])
      if (it.assessment) {
        const { low, high, references, fast, mid, highSuggestion, note } = it.assessment
        await c.query(
          `INSERT INTO "TD_card_price_assessments" (receipt_item_id, name_original, price_low, price_high, price_source,
             price_link, suggest_fast, suggest_mid, suggest_high, suggest_note, sell_price)
           VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)`,
          [receiptItem.rows[0].id, name, low, high, references.map(row => row.name), references.map(row => row.link).filter(Boolean),
            fast, mid, highSuggestion, note, it.price])
      }
      // a card lives on one shelf: a chosen shelf moves it, otherwise it stays where it is
      const row = (await c.query(
        `UPDATE "MD_cards" SET quantity_on_hand = coalesce(quantity_on_hand, 0) + $1, price_thb = $2, location_id = coalesce($3, location_id), updated_at = now()
          WHERE id = $4 RETURNING location_id`, [it.quantity, it.price, it.loc, id])).rows[0]
      await c.query(
        `INSERT INTO "TD_stock_movements" (activity, card_id, quantity, to_location_id, receipt_id, note, operator) VALUES ('receive', $1, $2, $3, $4, $5, $6)`,
        [id, it.quantity, row.location_id, receiptId, `รับเข้าการ์ด ${no}`, req.user.name])
      if (oldPrice != null && Number(oldPrice) !== it.price) priceChanges++
      cardCodes.add('C' + String(id).padStart(4, '0'))
      units += it.quantity
      totalCost += it.quantity * it.cost
    }
    return { receipt_no: no, titles: clean.length, units, total_cost: Math.round(totalCost * 100) / 100,
      new_cards: newCards, price_changes: priceChanges, card_codes: [...cardCodes] }
  }).catch(error => {
    if (['42P01', '42703'].includes(error.code) && clean.some(item => item.collection || item.assessment)) {
      throw new HttpError(503, 'card collection migration required')
    }
    throw error
  })
  res.status(201).json(out)
})

// ---- issuing ----
router.post('/issue', async (req, res) => {
  const { quantity, price, purpose, note, issueChannel } = issueFields(req.body)
  const card_id = toId(req.body.card_id)
  const out = await tx(async (c) => {
    const card = (await c.query('SELECT id, location_id, quantity_on_hand FROM "MD_cards" WHERE id = $1 FOR UPDATE', [card_id])).rows[0]
    if (!card) throw new HttpError(404, 'card not found')
    if ((card.quantity_on_hand ?? 0) < quantity) throw new HttpError(409, `not enough stock (${card.quantity_on_hand ?? 0} left)`)
    const left = (await c.query('UPDATE "MD_cards" SET quantity_on_hand = quantity_on_hand - $1, updated_at = now() WHERE id = $2 RETURNING quantity_on_hand', [quantity, card.id])).rows[0].quantity_on_hand
    await c.query(
      `INSERT INTO "TD_stock_movements" (activity, card_id, quantity, from_location_id, unit_price, purpose, note, operator, issue_channel)
       VALUES ('issue', $1, $2, $3, $4, $5, $6, $7, $8)`,
      [card.id, quantity, card.location_id, price, purpose, note, req.user.name, issueChannel])
    return { card_id: card.id, issued: quantity, left }
  })
  res.status(201).json(out)
})

router.get('/issues/recent', async (req, res) => {
  const limit = Math.min(50, Math.max(1, parseInt(req.query.limit, 10) || 5))
  const { rows } = await query(
    `SELECT m.id, m.occurred_at AS at, m.quantity, m.unit_price, m.purpose, m.issue_channel, coalesce(m.operator, '') AS operator, c.cover_url, c.title
       FROM "TD_stock_movements" m JOIN "MD_cards" c ON c.id = m.card_id
      WHERE m.activity = 'issue' ORDER BY m.occurred_at DESC, m.id DESC LIMIT $1`, [limit])
  res.json({ items: rows })
})

// put a card in a set (or take it out with card_set_id null)
router.patch('/:id/set', async (req, res) => {
  const id = toId(req.params.id)
  const v = req.body?.card_set_id
  const setId = v == null || v === '' ? null : toId(v)
  const r = await query('UPDATE "MD_cards" SET card_set_id = $1, updated_at = now() WHERE id = $2', [setId, id])
  if (!r.rowCount) throw new HttpError(404, 'not found')
  res.json((await query(`SELECT * FROM (${CARDS_BASE}) x WHERE id = $1`, [id])).rows[0])
})

// ---- edit one card from its detail dialog: only the fields sent change ----
// The product type stays as received; box / pack fields apply only to boxes and packs, finish / condition only to singles.
// A new quantity is logged as a receive / issue movement so the history still adds up.
const CARD_TEXT = { title: 150, subtitle: 300, name_th: 150, name_en: 150, name_jp: 150, set_name: 80, set_code: 40,
  card_number: 40, rarity: 48, language: 48, illustrator: 80, product_code: 40 }
router.patch('/:id', async (req, res) => {
  const id = toId(req.params.id)
  const body = req.body ?? {}
  const has = (k) => body[k] !== undefined
  const set = {}
  for (const [k, max] of Object.entries(CARD_TEXT)) if (has(k)) set[k] = text(body[k] == null ? '' : String(body[k]), max) || null
  if (has('title') && !set.title) throw new HttpError(400, 'card name required')
  if (has('cover_url')) set.cover_url = coverUrl(body.cover_url)
  if (has('hp')) set.hp = hpOf(body.hp)
  if (has('finish')) set.finish = oneOf(body.finish, FINISHES, 'invalid card finish')
  if (has('card_condition')) set.card_condition = oneOf(body.card_condition, CONDITIONS, 'invalid card condition')
  if (has('ean13')) {
    const ean = text(body.ean13 == null ? '' : String(body.ean13), 13)
    if (!EAN13.test(ean)) throw new HttpError(400, 'ean13 must be 13 digits')
    set.ean13 = ean
  }
  if (has('units_per')) {
    const units = body.units_per == null || body.units_per === '' ? null : Number(body.units_per)
    if (units != null && (!Number.isInteger(units) || units < 1 || units > 10000)) throw new HttpError(400, 'invalid units per product')
    set.units_per = units
  }
  if (has('price')) set.price_thb = body.price == null || body.price === '' ? null : money(body.price, 9999999)
  const category = has('category') ? text(body.category == null ? '' : String(body.category), 64) : undefined
  let quantity
  if (has('quantity') && body.quantity !== '' && body.quantity !== null) {
    quantity = Number(body.quantity)
    if (!Number.isInteger(quantity) || quantity < 0 || quantity > 99999) throw new HttpError(400, 'quantity must be 0-99999')
  }
  if (!Object.keys(set).length && quantity === undefined && category === undefined) throw new HttpError(400, 'nothing to change')

  await tx(async (c) => {
    const card = (await c.query('SELECT product_type, quantity_on_hand, location_id, categories FROM "MD_cards" WHERE id = $1 FOR UPDATE', [id])).rows[0]
    if (!card) throw new HttpError(404, 'not found')
    const single = card.product_type === 'single'
    for (const k of single ? ['ean13', 'units_per', 'product_code'] : ['finish', 'card_condition', 'category']) {
      if (k in set || (k === 'category' && category !== undefined)) throw new HttpError(400, `${k} does not apply to this product type`)
    }
    if (category !== undefined) { // replaces the first category and keeps the others
      const rest = (card.categories ?? []).slice(1).filter((x) => x.toLowerCase() !== category.toLowerCase())
      set.categories = category ? [category, ...rest] : rest
    }
    const cols = Object.keys(set)
    if (cols.length) {
      await c.query(`UPDATE "MD_cards" SET ${cols.map((k, i) => `${k} = $${i + 2}`).join(', ')}, updated_at = now() WHERE id = $1`,
        [id, ...cols.map((k) => set[k])])
    }
    if (quantity !== undefined && quantity !== card.quantity_on_hand) {
      await c.query('UPDATE "MD_cards" SET quantity_on_hand = $1, updated_at = now() WHERE id = $2', [quantity, id])
      const delta = quantity - (card.quantity_on_hand ?? 0)
      if (card.quantity_on_hand != null && delta) { // the first count of an uncounted card only records the number
        const note = 'ปรับยอดคงเหลือจากการแก้ไขข้อมูลการ์ด'
        await c.query(delta > 0
          ? `INSERT INTO "TD_stock_movements" (activity, card_id, quantity, to_location_id, note, operator) VALUES ('receive', $1, $2, $3, $4, $5)`
          : `INSERT INTO "TD_stock_movements" (activity, card_id, quantity, from_location_id, purpose, note, operator) VALUES ('issue', $1, $2, $3, 'other', $4, $5)`,
        [id, Math.abs(delta), card.location_id, note, req.user.name])
      }
    }
  }).catch((error) => {
    if (error.code === '23505') throw new HttpError(409, 'ean13 already used by another card')
    throw error
  })
  res.json((await query(`SELECT * FROM (${CARDS_BASE}) x WHERE id = $1`, [id])).rows[0])
})

router.delete('/:id', async (req, res) => {
  const id = toId(req.params.id)
  await tx(async (c) => {
    const card = (await c.query(
      `SELECT c.*, l.code AS location_code FROM "MD_cards" c LEFT JOIN "MD_locations" l ON l.id = c.location_id WHERE c.id = $1 FOR UPDATE OF c`, [id])).rows[0]
    if (!card) throw new HttpError(404, 'not found')
    const moves = (await c.query('SELECT count(*)::int AS n FROM "TD_stock_movements" WHERE card_id = $1', [id])).rows[0].n
    const archive = await archiveItem(c, 'card', id)
    await logDeletion(c, {
      type: 'card', id, by: req.user.name, movements: moves, name: card.title,
      snapshot: { ...archive.item, location_code: card.location_code, _archive: archive.rows },
      code: card.ean13 || [card.set_code, card.card_number].filter(Boolean).join(' ') || card.product_code,
      quantity: card.quantity_on_hand, locations: card.location_code,
    })
    await c.query('DELETE FROM "TD_stock_movements" WHERE card_id = $1', [id])
    await c.query('DELETE FROM "TD_stock_receipt_items" WHERE card_id = $1', [id])
    await c.query('DELETE FROM "MD_cards" WHERE id = $1', [id])
  })
  res.status(204).end()
})
