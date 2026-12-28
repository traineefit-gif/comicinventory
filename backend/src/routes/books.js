import { setQuantity } from '../lib/book-quantity.js'
import { coverUrl, httpUrl, issueFields, money, receiptItems, text, numeric } from '../lib/validation.js'
import { Router } from 'express'
import { query, tx } from '../db.js'
import { booksBase, BOOKS_BASE } from '../lib/inventory-queries.js'
import { HttpError, likeOf, paging, toId } from '../lib/http.js'
import { stockList } from '../lib/stock.js'
import { lookupBook, seriesRows } from '../lib/book-lookup.js'
import { newReceipt } from '../lib/receipts.js'
import { sameSeries } from '../lib/series-match.js'
import { logDeletion } from '../lib/deletion-log.js'
import { archiveItem } from '../lib/item-archive.js'
import { isbnChecksumOk, isbnTwin } from '../lib/isbn.js'
import { coverPrices } from '../lib/list-price.js'

const ISBN_RE = /^([0-9]{13}|[0-9]{9}[0-9X])$/ // same rule as the books table

export const router = Router()

// Transfer unassigned copies or reconcile the counted quantities on one shelf.
router.post('/shelve', async (req, res) => {
  const { location_id, items, mode = 'transfer' } = req.body ?? {}
  const destination = toId(location_id)
  if (mode !== 'transfer' && mode !== 'count') throw new HttpError(400, 'invalid shelving mode')
  const count = mode === 'count'
  if (!Array.isArray(items) || !items.length || items.length > 200) {
    throw new HttpError(400, 'items required (1-200)')
  }
  const ids = new Set()
  const batch = items.map(item => {
    const id = toId(item?.book_id)
    const quantity = numeric(item?.quantity)
    if (ids.has(id) || !Number.isInteger(quantity) || quantity < 1 || quantity > 9999) {
      throw new HttpError(400, 'invalid or duplicate item')
    }
    ids.add(id)
    const { expected_on_shelf, expected_unassigned } = item
    if (count && ![expected_on_shelf, expected_unassigned].every(n => Number.isSafeInteger(n) && n >= 0)) {
      throw new HttpError(400, 'invalid expected stock')
    }
    return { id, quantity, expected_on_shelf, expected_unassigned }
  })
  const result = await tx(async (c) => {
    // Take the same book locks as receive, issue and count. Lock in ID order.
    const locked = await c.query(
      'SELECT id FROM "MD_books" WHERE id = ANY($1::bigint[]) ORDER BY id FOR UPDATE', [[...ids]])
    if (locked.rowCount !== batch.length) throw new HttpError(404, 'book not found')
    const shelf = (await c.query(
      'SELECT id, code, status FROM "MD_locations" WHERE id = $1 FOR SHARE', [destination])).rows[0]
    if (!shelf || shelf.status !== 'active') throw new HttpError(409, 'shelf unavailable')
    let units = 0
    for (const { id, quantity, expected_on_shelf, expected_unassigned } of batch) {
      let moved = quantity
      let adjustment = 0
      if (count) {
        const stock = (await c.query(
          `SELECT location_id, coalesce(quantity_on_hand, 0) AS quantity FROM "TD_book_inventory"
            WHERE book_id = $1 AND (location_id IS NULL OR location_id = $2) FOR UPDATE`, [id, destination])).rows
        const onShelf = stock.find(row => row.location_id !== null)?.quantity ?? 0
        const unassigned = stock.find(row => row.location_id === null)?.quantity ?? 0
        if (onShelf !== expected_on_shelf || unassigned !== expected_unassigned) {
          throw new HttpError(409, 'stock changed since scan')
        }
        const difference = quantity - onShelf
        moved = Math.min(Math.max(difference, 0), unassigned)
        adjustment = difference - moved
      }
      if (moved) {
        const source = await c.query(
          `UPDATE "TD_book_inventory" SET quantity_on_hand = quantity_on_hand - $2, updated_at = now()
           WHERE book_id = $1 AND location_id IS NULL AND quantity_on_hand >= $2`, [id, moved])
        if (!source.rowCount) throw new HttpError(409, 'not enough unassigned stock')
      }
      if (moved || adjustment) await c.query(
        `INSERT INTO "TD_book_inventory" (book_id, location_id, quantity_on_hand) VALUES ($1, $2, $3)
           ON CONFLICT ON CONSTRAINT book_inventory_book_location_unique
           DO UPDATE SET quantity_on_hand = ${count ? 'EXCLUDED.quantity_on_hand' : 'coalesce("TD_book_inventory".quantity_on_hand, 0) + EXCLUDED.quantity_on_hand'}, updated_at = now()`,
        [id, destination, quantity])
      if (moved) await c.query(
        `INSERT INTO "TD_stock_movements" (activity, book_id, quantity, to_location_id, note, operator)
           VALUES ('shelve', $1, $2, $3, $4, $5)`,
        [id, moved, destination, shelf.code, req.user.name])
      if (adjustment) {
        const note = `ปรับยอดจากการนับหนังสือบนชั้น ${shelf.code}`
        await c.query(
          `INSERT INTO "TD_stock_movements" (activity, book_id, quantity, from_location_id, to_location_id, purpose, note, operator)
             VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
          adjustment > 0
            ? ['receive', id, adjustment, null, destination, null, note, req.user.name]
            : ['issue', id, -adjustment, destination, null, 'other', note, req.user.name])
      }
      units += quantity
    }
    return { location_id: shelf.id, code: shelf.code, units }
  })
  res.status(201).json(result)
})

router.get('/', async (req, res) => {
  res.json(await stockList(req, {
    base: BOOKS_BASE,
    search: (p) => `title_th ILIKE ${p} OR title_en ILIKE ${p} OR title_jp ILIKE ${p}
      OR author_th ILIKE ${p} OR author_en ILIKE ${p} OR author_jp ILIKE ${p} OR isbn ILIKE ${p}`,
    orders: { latest: 'id DESC', title: 'title, volume NULLS LAST, id', quantity: 'quantity ASC NULLS FIRST, id' },
  }))
})

// ---- receiving: ISBN lookup ----
const normIsbn = (s) => String(s ?? '').replace(/[\s-]/g, '').toUpperCase()
// optional ISBN: '' / null -> null, otherwise it must be valid
const optIsbn = (s, what = 'isbn') => {
  if (s != null && typeof s !== 'string' && !Number.isSafeInteger(s)) throw new HttpError(400, 'invalid isbn')
  const v = normIsbn(s)
  if (!v) return null
  if (!ISBN_RE.test(v)) throw new HttpError(400, `invalid ${what}`)
  return v
}
// publication year: '' / null -> null, otherwise 1-9999
const optYear = (v, what = 'publication_year') => {
  if (v == null || (typeof v === 'string' && !v.trim())) return null
  const n = numeric(v)
  if (!Number.isInteger(n) || n < 1 || n > 9999) throw new HttpError(400, `${what} must be a year`)
  return n
}
const optNotes = (v) => {
  return text(v, 1000) || null
}
// a book picked by id (books with no ISBN) or by ISBN
async function findBook(c, { book_id, isbn }) {
  if (book_id != null && book_id !== '') return (await c.query('SELECT id, price_thb FROM "MD_books" WHERE id = $1 AND ($2::text IS NULL OR isbn = $2) FOR UPDATE', [toId(book_id), isbn])).rows[0]
  if (isbn) return (await c.query('SELECT id, price_thb FROM "MD_books" WHERE isbn = $1 FOR UPDATE', [isbn])).rows[0]
  return undefined
}

router.get('/lookup', async (req, res) => {
  const isbn = optIsbn(req.query.isbn)
  const hint = String(req.query.q ?? '').trim().slice(0, 200)
  res.json(await lookupBook(isbn, hint, req.query.refresh === '1'))
})

router.get('/series', async (_req, res) => {
  const rows = await seriesRows()
  res.json(rows.sort((a, b) => a.label.localeCompare(b.label)))
})

router.get('/series/catalog', async (req, res) => {
  const { limit, offset } = paging(req.query, 12)
  const term = String(req.query.search ?? '').trim()
  // a series title in any language, or the exact ISBN of one of its volumes (a scanned barcode, either ISBN form)
  const code = term.replace(/[\s-]/g, '').toUpperCase()
  const params = term ? [likeOf(term), [code, isbnTwin(code)].filter(Boolean)] : []
  const from = `FROM "MD_book_sets" s
    WHERE EXISTS (SELECT 1 FROM "MD_books" b WHERE b.book_set_id = s.id)
    ${term ? `AND (s.title_th ILIKE $1 OR s.title_en ILIKE $1 OR s.title_jp ILIKE $1
      OR EXISTS (SELECT 1 FROM "MD_books" v WHERE v.book_set_id = s.id AND v.isbn = ANY($2::text[])))` : ''}`
  const page = `SELECT id, title_th, title_en, title_jp, coalesce(
      nullif(btrim(title_en), ''), nullif(btrim(title_th), ''), nullif(btrim(title_jp), '')
    ) AS title ${from} ORDER BY title, id
    LIMIT $${params.length + 1} OFFSET $${params.length + 2}`
  const [count, list] = await Promise.all([
    query(`SELECT count(*)::int AS total ${from}`, params),
    query(`SELECT p.*,
      (SELECT count(*)::int FROM "MD_books" b WHERE b.book_set_id = p.id) AS volumes,
      (SELECT b.cover_url FROM "MD_books" b WHERE b.book_set_id = p.id AND b.cover_url <> '' ORDER BY b.id LIMIT 1) AS cover_url
      FROM (${page}) p ORDER BY p.title, p.id`, [...params, limit, offset]),
  ])
  res.json({ items: list.rows, total: count.rows[0].total })
})

router.get('/series/catalog/:id/books', async (req, res) => {
  const id = toId(req.params.id)
  const { limit, offset } = paging(req.query, 12)
  const [count, list] = await Promise.all([
    query('SELECT count(*)::int AS total FROM "MD_books" WHERE book_set_id = $1', [id]),
    query(`${booksBase('WHERE bk.book_set_id = $1')}
      ORDER BY volume NULLS LAST, volume_label NULLS LAST, id LIMIT $2 OFFSET $3`, [id, limit, offset]),
  ])
  res.json({ items: list.rows, total: count.rows[0].total })
})

// ---- bulk pricing: books by series, the ones without a price first (see frontend views/BookPrices.vue) ----
const SERIES_TITLE = "coalesce(nullif(btrim(s.title_en), ''), nullif(btrim(s.title_th), ''), nullif(btrim(s.title_jp), ''))"
router.get('/pricing', async (req, res) => {
  const { limit, offset } = paging(req.query, 50, 100)
  const term = String(req.query.search ?? '').trim().slice(0, 100)
  const params = []
  const where = []
  if (term) {
    params.push(likeOf(term))
    where.push(`(b.title_th ILIKE $1 OR b.title_en ILIKE $1 OR b.title_jp ILIKE $1 OR b.isbn ILIKE $1
      OR s.title_th ILIKE $1 OR s.title_en ILIKE $1 OR s.title_jp ILIKE $1)`)
  }
  const missing = req.query.missing !== '0'
  const from = `FROM "MD_books" b LEFT JOIN "MD_book_sets" s ON s.id = b.book_set_id`
  const w = (extra) => { const all = [...where, ...extra]; return all.length ? 'WHERE ' + all.join(' AND ') : '' }
  const [counts, list] = await Promise.all([
    query(`SELECT count(*) FILTER (WHERE b.price_thb IS NULL)::int AS missing, count(*)::int AS "all" ${from} ${w([])}`, params),
    query(`SELECT b.id, b.isbn, b.cover_url, b.volume_label, b.price_thb AS price, b.cost_thb AS cost,
        b.title_th, b.title_en, b.title_jp, b.book_set_id AS series_id, s.title_th AS series_th, s.title_en AS series_en, s.title_jp AS series_jp,
        (SELECT count(*)::int FROM "MD_books" x WHERE x.book_set_id = b.book_set_id) AS series_books,
        (SELECT count(*)::int FROM "MD_books" x WHERE x.book_set_id = b.book_set_id AND x.price_thb IS NULL) AS series_missing
      ${from} ${w(missing ? ['b.price_thb IS NULL'] : [])}
      ORDER BY ${SERIES_TITLE} NULLS LAST, s.id NULLS LAST,
        CASE WHEN b.volume_label ~ '^[0-9]{1,9}$' THEN b.volume_label::int END NULLS LAST, b.volume_label NULLS LAST, b.id
      LIMIT ${limit} OFFSET ${offset}`, params),
  ])
  const c = counts.rows[0]
  res.json({ items: list.rows, total: missing ? c.missing : c.all, counts: c })
})

// The shop's formula for suggested prices (cover yen x rate, rounded up to step baht), the same on every device.
// used_rate turns a used price seen on a Japanese site (yen) into baht, rounded up the same way; null until an admin sets it.
// Until migration 016 has run there is no settings table: everyone gets the default and saving says so.
const FORMULA_KEY = 'book_price_formula'
const FORMULA_DEFAULT = { rate: 0.18, step: 5, used_rate: null }
const okRate = (r) => r > 0 && r <= 99 && Number(r.toFixed(3)) === r
const FORMULA_STEPS = [1, 5, 10]
router.get('/price-formula', async (_req, res) => {
  try {
    const r = (await query('SELECT value, updated_by, updated_at FROM "SYS_settings" WHERE key = $1', [FORMULA_KEY])).rows[0]
    res.json(r ? { ...FORMULA_DEFAULT, ...r.value, updated_by: r.updated_by, updated_at: r.updated_at } : { ...FORMULA_DEFAULT, updated_by: null, updated_at: null })
  } catch (e) {
    if (e.code !== '42P01') throw e
    res.json({ ...FORMULA_DEFAULT, updated_by: null, updated_at: null })
  }
})
// The used-price yen rate alone: anyone signed in may set it (the cover formula stays with admins). Only that field changes.
router.put('/price-formula/used-rate', async (req, res) => {
  const raw = req.body?.used_rate
  const usedRate = raw == null || raw === '' ? null : numeric(raw)
  if (usedRate !== null && !okRate(usedRate)) throw new HttpError(400, 'used_rate must be above 0 and at most 99, 3 decimals')
  try {
    const r = (await query(`INSERT INTO "SYS_settings" (key, value, updated_by) VALUES ($1, $2, $3)
      ON CONFLICT (key) DO UPDATE SET value = "SYS_settings".value || jsonb_build_object('used_rate', EXCLUDED.value->'used_rate'),
        updated_by = EXCLUDED.updated_by, updated_at = CURRENT_TIMESTAMP
      RETURNING value, updated_by, updated_at`, [FORMULA_KEY, { ...FORMULA_DEFAULT, used_rate: usedRate }, req.user.name])).rows[0]
    res.json({ ...FORMULA_DEFAULT, ...r.value, updated_by: r.updated_by, updated_at: r.updated_at })
  } catch (e) {
    if (e.code === '42P01') throw new HttpError(503, 'migration required')
    throw e
  }
})
router.put('/price-formula', async (req, res) => {
  if (req.user.role !== 'admin') throw new HttpError(403, 'forbidden')
  const rate = numeric(req.body?.rate)
  const step = numeric(req.body?.step)
  if (!okRate(rate)) throw new HttpError(400, 'rate must be above 0 and at most 99, 3 decimals')
  if (!FORMULA_STEPS.includes(step)) throw new HttpError(400, 'step must be 1, 5 or 10')
  const raw = req.body?.used_rate
  const usedRate = raw == null || raw === '' ? null : numeric(raw)
  if (usedRate !== null && !okRate(usedRate)) throw new HttpError(400, 'used_rate must be above 0 and at most 99, 3 decimals')
  try {
    const r = (await query(`INSERT INTO "SYS_settings" (key, value, updated_by) VALUES ($1, $2, $3)
      ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_by = EXCLUDED.updated_by, updated_at = CURRENT_TIMESTAMP
      RETURNING value, updated_by, updated_at`, [FORMULA_KEY, { rate, step, used_rate: usedRate }, req.user.name])).rows[0]
    res.json({ ...FORMULA_DEFAULT, ...r.value, updated_by: r.updated_by, updated_at: r.updated_at })
  } catch (e) {
    if (e.code === '42P01') throw new HttpError(503, 'migration required')
    throw e
  }
})

// Japanese cover prices (yen) for books on the pricing page, by book id: a hint for the price, never saved.
router.get('/cover-prices', async (req, res) => {
  const ids = [...new Set(String(req.query.ids ?? '').split(',').filter(Boolean).map(toId))]
  if (!ids.length || ids.length > 100) throw new HttpError(400, 'ids must be 1-100 book ids')
  const { rows } = await query('SELECT id, isbn FROM "MD_books" WHERE id = ANY($1::bigint[])', [ids])
  const yen = await coverPrices(rows.map((r) => r.isbn))
  const prices = {}
  for (const r of rows) if (yen.get(r.isbn) != null) prices[r.id] = yen.get(r.isbn)
  res.json({ prices })
})

// Many prices at once: [{ id, price?, cost? }]. Each selling price change is a price history row, as with a single edit;
// the cost per copy has no history, as in the single edit.
router.post('/prices', async (req, res) => {
  const items = req.body?.items
  if (!Array.isArray(items) || !items.length || items.length > 200) throw new HttpError(400, 'items must be 1-200 prices')
  const wanted = new Map()
  for (const it of items) {
    const price = it?.price === undefined ? undefined : money(it.price, 9999999)
    const cost = it?.cost === undefined ? undefined : money(it.cost, 9999999)
    if (price === undefined && cost === undefined) throw new HttpError(400, 'price or cost required')
    wanted.set(toId(it?.id), { price, cost })
  }
  const updated = await tx(async (c) => {
    const rows = (await c.query('SELECT id, price_thb, cost_thb FROM "MD_books" WHERE id = ANY($1::bigint[]) ORDER BY id FOR UPDATE', [[...wanted.keys()]])).rows
    if (rows.length !== wanted.size) throw new HttpError(404, 'book not found')
    let n = 0
    for (const r of rows) {
      const { price, cost } = wanted.get(Number(r.id))
      const newPrice = price !== undefined && r.price_thb !== price
      const newCost = cost !== undefined && r.cost_thb !== cost
      if (newPrice) {
        await c.query('INSERT INTO "TD_price_history" (book_id, old_price, new_price) VALUES ($1, $2, $3)', [r.id, r.price_thb, price])
        await c.query('UPDATE "MD_books" SET price_thb = $1 WHERE id = $2', [price, r.id])
      }
      if (newCost) await c.query('UPDATE "MD_books" SET cost_thb = $1 WHERE id = $2', [cost, r.id])
      if (newPrice || newCost) n++
    }
    return n
  })
  res.json({ updated })
})

// Price list import, step 1: which books do these ISBNs name? Either ISBN form matches (10 or 13 digits).
// Returns { books: { <isbn as sent>: { id, isbn, titles, series titles, price, cost } } }; ISBNs not in stock are left out.
router.post('/prices/match', async (req, res) => {
  const list = req.body?.isbns
  if (!Array.isArray(list) || !list.length || list.length > 10000) throw new HttpError(400, 'isbns must be 1-10000 ISBNs')
  const sent = [...new Set(list.map((x) => optIsbn(x)).filter(Boolean))]
  const lookFor = [...new Set(sent.flatMap((x) => [x, isbnTwin(x)]).filter(Boolean))]
  const { rows } = await query(`SELECT b.id, b.isbn, b.volume_label, b.title_th, b.title_en, b.title_jp, b.price_thb AS price, b.cost_thb AS cost,
      s.title_th AS series_th, s.title_en AS series_en, s.title_jp AS series_jp
    FROM "MD_books" b LEFT JOIN "MD_book_sets" s ON s.id = b.book_set_id WHERE b.isbn = ANY($1::text[])`, [lookFor])
  const byIsbn = new Map(rows.map((r) => [r.isbn, r]))
  const books = {}
  for (const x of sent) {
    const b = byIsbn.get(x) ?? byIsbn.get(isbnTwin(x))
    if (b) books[x] = b
  }
  res.json({ books })
})

// ---- receiving: confirm a batch (one transaction) ----
router.post('/receive', async (req, res) => {
  const clean = receiptItems(req.body, 'book', (it) => {
    const isbn = optIsbn(it.isbn)
    const book_id = it.book_id == null || it.book_id === '' ? null : toId(it.book_id)
    const nb = it.new_book ?? null
    if (!isbn && !book_id && !nb) throw new HttpError(400, 'isbn, book_id or new_book required')
    if (nb !== null) {
      if (typeof nb !== 'object' || Array.isArray(nb)) throw new HttpError(400, 'invalid new_book')
      for (const key of TEXT_FIELDS) {
        if (key === 'cover_url') nb[key] = coverUrl(nb[key])
        else if (key === 'volume_label' && Number.isInteger(nb[key])) nb[key] = String(nb[key])
        else nb[key] = text(nb[key])
      }
    }
    return { isbn, book_id, nb }
  })

  const out = await tx(async (c) => {
    const { no, id: receiptId } = await newReceipt(c, req.user.name, clean)
    let units = 0, totalCost = 0, newBooks = 0, priceChanges = 0

    for (const it of clean) {
      let book = await findBook(c, it)
      if (!book && it.book_id != null && it.book_id !== '') throw new HttpError(404, `book ${it.book_id} not found`)
      if (!book) {
        if (!it.nb) throw new HttpError(400, `isbn ${it.isbn} is not registered and has no new_book data`)
        if (it.isbn && !isbnChecksumOk(it.isbn)) throw new HttpError(400, 'isbn check digit')
        const nb = it.nb
        const names = [nb.title_en, nb.title_th, nb.title_jp].map((s) => String(s ?? '').trim())
        if (!names.some(Boolean)) throw new HttpError(400, `${it.isbn ?? 'new book'}: a title in at least one language is required`)
        const year = optYear(nb.publication_year), notes = optNotes(nb.notes)
        const language = text(nb.publication_language, 80) || null
        const website = httpUrl(nb.website_url, 'website_url')
        // join the series with the same English (or else Japanese) title, ignoring case, spaces and punctuation, or start a new one
        let setId = names[0] || names[2]
          ? sameSeries((await c.query('SELECT id, title_en, title_jp FROM "MD_book_sets" ORDER BY id')).rows, { title_en: names[0], title_jp: names[2] })?.id ?? null
          : null
        setId ??= (await c.query('INSERT INTO "MD_book_sets" (title_en, title_th, title_jp) VALUES ($1, $2, $3) RETURNING id', names.map((s) => s || null))).rows[0].id
        book = (await c.query(
          `INSERT INTO "MD_books" (book_set_id, isbn, title_en, title_th, title_jp, author_en, author_th, author_jp, publisher, volume_label, cover_url, publication_year, notes, publication_language, website_url, price_thb)
           VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,NULL) RETURNING id, price_thb`,
          [setId, it.isbn, names[0] || null, names[1] || null, names[2] || null,
            nb.author_en || null, nb.author_th || null, nb.author_jp || null, nb.publisher || null, nb.volume_label || null, nb.cover_url || null, year, notes, language, website],
        )).rows[0]
        newBooks++
      }
      if (book.price_thb !== it.price) {
        await c.query('INSERT INTO "TD_price_history" (book_id, old_price, new_price) VALUES ($1,$2,$3)', [book.id, book.price_thb, it.price])
        await c.query('UPDATE "MD_books" SET price_thb = $1 WHERE id = $2', [it.price, book.id])
        if (book.price_thb != null) priceChanges++
      }
      await c.query('INSERT INTO "TD_stock_receipt_items" (receipt_id, book_id, location_id, quantity, cost_price) VALUES ($1,$2,$3,$4,$5)', [receiptId, book.id, it.loc, it.quantity, it.cost])
      await c.query('UPDATE "MD_books" SET cost_thb = $1 WHERE id = $2', [it.cost, book.id]) // latest receipt sets the book's cost
      await c.query(
        `INSERT INTO "TD_book_inventory" (book_id, location_id, quantity_on_hand) VALUES ($1,$2,$3)
         ON CONFLICT ON CONSTRAINT book_inventory_book_location_unique
         DO UPDATE SET quantity_on_hand = coalesce("TD_book_inventory".quantity_on_hand, 0) + EXCLUDED.quantity_on_hand, updated_at = now()`,
        [book.id, it.loc, it.quantity],
      )
      await c.query(
        `INSERT INTO "TD_stock_movements" (activity, book_id, quantity, to_location_id, receipt_id, note, operator)
         VALUES ('receive', $1, $2, $3, $4, $5, $6)`,
        [book.id, it.quantity, it.loc, receiptId, `รับเข้าด้วยการสแกน ${no}`, req.user.name],
      )
      units += it.quantity
      totalCost += it.quantity * it.cost
    }
    return { receipt_no: no, titles: clean.length, units, total_cost: Math.round(totalCost * 100) / 100, new_books: newBooks, price_changes: priceChanges }
  })
  res.status(201).json(out)
})

// ---- issuing (เบิกออก) ----
// A registered book with the shelves holding it (most copies first)
router.get('/shelves', async (req, res) => {
  const byId = req.query.id != null && req.query.id !== ''
  const isbn = byId ? null : normIsbn(req.query.isbn)
  if (!byId && !ISBN_RE.test(isbn)) throw new HttpError(400, 'invalid isbn')
  const book = (await query(`SELECT * FROM (${BOOKS_BASE}) x WHERE ${byId ? 'id' : 'isbn'} = $1`, [byId ? toId(req.query.id) : isbn])).rows[0]
  if (!book) throw new HttpError(404, 'book not registered')
  // stock that is not on a shelf yet has location_id / code null
  const shelves = (await query(
    `SELECT l.id AS location_id, l.code, l.zone, i.quantity_on_hand AS quantity
       FROM "TD_book_inventory" i LEFT JOIN "MD_locations" l ON l.id = i.location_id
      WHERE i.book_id = $1 AND coalesce(i.quantity_on_hand, 0) > 0
      ORDER BY i.quantity_on_hand DESC, l.code NULLS LAST`, [book.id])).rows
  res.json({ book, shelves })
})

router.post('/issue', async (req, res) => {
  const { quantity, price, purpose, note, issueChannel } = issueFields(req.body)
  const { book_id, location_id } = req.body
  const isbn = optIsbn(req.body.isbn)
  if (!isbn && (book_id == null || book_id === '')) throw new HttpError(400, 'isbn or book_id required')
  const out = await tx(async (c) => {
    const book = await findBook(c, { book_id, isbn })
    if (!book) throw new HttpError(404, 'book not registered')
    // the chosen shelf ('none' = copies not on a shelf yet), or the one holding the most copies
    const none = location_id === 'none'
    const inv = (await c.query(
      `SELECT id, location_id, quantity_on_hand FROM "TD_book_inventory"
        WHERE book_id = $1 AND ($3 AND location_id IS NULL OR NOT $3 AND ($2::bigint IS NULL OR location_id = $2)) AND coalesce(quantity_on_hand, 0) > 0
        ORDER BY quantity_on_hand DESC LIMIT 1 FOR UPDATE`,
      [book.id, none || location_id == null || location_id === '' ? null : toId(location_id), none])).rows[0]
    if (!inv || inv.quantity_on_hand < quantity) throw new HttpError(409, `not enough stock (${inv?.quantity_on_hand ?? 0} left)`)
    const left = (await c.query('UPDATE "TD_book_inventory" SET quantity_on_hand = quantity_on_hand - $1, updated_at = now() WHERE id = $2 RETURNING quantity_on_hand', [quantity, inv.id])).rows[0].quantity_on_hand
    await c.query(
      `INSERT INTO "TD_stock_movements" (activity, book_id, quantity, from_location_id, unit_price, purpose, note, operator, issue_channel)
       VALUES ('issue', $1, $2, $3, $4, $5, $6, $7, $8)`,
      [book.id, quantity, inv.location_id, price, purpose, note, req.user.name, issueChannel])
    return { book_id: book.id, issued: quantity, left_on_shelf: left }
  })
  res.status(201).json(out)
})

router.get('/issues/recent', async (req, res) => {
  const limit = Math.min(50, Math.max(1, parseInt(req.query.limit, 10) || 5))
  const { rows } = await query(
    `SELECT m.id, m.occurred_at AS at, m.quantity, m.unit_price, m.purpose, m.issue_channel, coalesce(m.operator, '') AS operator,
            b.isbn, b.cover_url, b.volume_label,
            coalesce(nullif(b.title_en, ''), nullif(b.title_th, ''), nullif(b.title_jp, ''), bs.title_en) AS title,
            coalesce(nullif(b.title_jp, ''), bs.title_jp) AS title_jp, coalesce(nullif(b.title_en, ''), bs.title_en) AS title_en, coalesce(nullif(b.title_th, ''), bs.title_th) AS title_th
       FROM "TD_stock_movements" m JOIN "MD_books" b ON b.id = m.book_id LEFT JOIN "MD_book_sets" bs ON bs.id = b.book_set_id
      WHERE m.activity = 'issue' ORDER BY m.occurred_at DESC, m.id DESC LIMIT $1`, [limit])
  res.json({ items: rows })
})

// ---- stock count (นับสต็อก): the number of copies actually on hand ----
router.post('/:id/count', async (req, res) => {
  const id = toId(req.params.id)
  if (req.body?.only_if_uncounted !== undefined && typeof req.body.only_if_uncounted !== 'boolean') {
    throw new HttpError(400, 'only_if_uncounted must be a boolean')
  }
  const quantity = numeric(req.body?.quantity)
  if (!Number.isInteger(quantity) || quantity < 0 || quantity > 99999) throw new HttpError(400, 'quantity must be 0-99999')
  const r = await tx(async (c) => {
    if (!(await c.query('SELECT 1 FROM "MD_books" WHERE id = $1 FOR UPDATE', [id])).rowCount) throw new HttpError(404, 'not found')
    if (req.body?.only_if_uncounted === true) {
      const counted = await c.query('SELECT 1 FROM "TD_book_inventory" WHERE book_id = $1 AND quantity_on_hand IS NOT NULL LIMIT 1', [id])
      if (counted.rowCount) throw new HttpError(409, 'book already counted')
    }
    return setQuantity(c, id, quantity, 'ปรับยอดจากการนับสต็อก', req.user.name)
  })
  res.json({ ...r, book: (await query(`SELECT * FROM (${BOOKS_BASE}) x WHERE id = $1`, [id])).rows[0] })
})

// ---- edit a book ----
// Body: any of the text fields below, price, and quantity (the new total on hand).
// A quantity change is applied to the shelf holding the most copies (a decrease spills over to the next shelves)
// and is logged as a stock movement so the history still adds up.
const TEXT_FIELDS = ['title_en', 'title_th', 'title_jp', 'author_en', 'author_th', 'author_jp', 'publisher', 'volume_label', 'cover_url']
router.patch('/:id', async (req, res) => {
  const id = toId(req.params.id)
  const body = req.body ?? {}
  const set = {}
  for (const k of TEXT_FIELDS) {
    if (body[k] === undefined) continue
    const v = k === 'cover_url' ? coverUrl(body[k]) : text(body[k])
    set[k] = v || null
  }
  if (body.isbn !== undefined) set.isbn = optIsbn(body.isbn)
  if (body.publication_year !== undefined) set.publication_year = optYear(body.publication_year)
  if (body.publication_language !== undefined) set.publication_language = text(body.publication_language, 80) || null
  if (body.website_url !== undefined) set.website_url = httpUrl(body.website_url, 'website_url')
  if (body.notes !== undefined) set.notes = optNotes(body.notes)
  let price
  if (body.price !== undefined && body.price !== '' && body.price !== null) {
    price = money(body.price, 9999999)
  }
  // cost price per copy; '' or null clears it
  let cost
  if (body.cost !== undefined) cost = body.cost === '' || body.cost === null ? null : money(body.cost, 9999999)
  let quantity
  if (body.quantity !== undefined && body.quantity !== '' && body.quantity !== null) {
    quantity = numeric(body.quantity)
    if (!Number.isInteger(quantity) || quantity < 0 || quantity > 99999) throw new HttpError(400, 'quantity must be 0-99999')
  }

  const cols = Object.keys(set)
  if (!cols.length && price === undefined && cost === undefined && quantity === undefined) throw new HttpError(400, 'nothing to change')
  await tx(async (c) => {
    const book = (await c.query('SELECT id, isbn, book_set_id, price_thb, title_en, title_th, title_jp FROM "MD_books" WHERE id = $1 FOR UPDATE', [id])).rows[0]
    if (!book) throw new HttpError(404, 'not found')
    // a new ISBN must have a valid check digit; keeping an old one saved with a typo is still allowed
    if (set.isbn && set.isbn !== book.isbn && !isbnChecksumOk(set.isbn)) throw new HttpError(400, 'isbn check digit')
    const names = ['title_en', 'title_th', 'title_jp'].map((k) => (k in set ? set[k] : book[k]))
    if (!names.some(Boolean) && !book.book_set_id) throw new HttpError(400, 'a title in at least one language is required')

    if (cols.length) await c.query(`UPDATE "MD_books" SET ${cols.map((k, i) => `${k} = $${i + 2}`).join(', ')} WHERE id = $1`, [id, ...cols.map((k) => set[k])])
    if (price !== undefined && price !== book.price_thb) {
      await c.query('INSERT INTO "TD_price_history" (book_id, old_price, new_price) VALUES ($1,$2,$3)', [id, book.price_thb, price])
      await c.query('UPDATE "MD_books" SET price_thb = $1 WHERE id = $2', [price, id])
    }
    if (cost !== undefined) await c.query('UPDATE "MD_books" SET cost_thb = $1 WHERE id = $2', [cost, id])
    if (quantity !== undefined) await setQuantity(c, id, quantity, 'ปรับยอดคงเหลือจากการแก้ไขข้อมูลหนังสือ', req.user.name)
  })
  res.json((await query(`SELECT * FROM (${BOOKS_BASE}) x WHERE id = $1`, [id])).rows[0])
})

// ---- delete a book together with everything that points at it; the deletion log keeps who, when and what ----
router.delete('/:id', async (req, res) => {
  const id = toId(req.params.id)
  const found = await tx(async (c) => {
    const book = (await c.query('SELECT * FROM "MD_books" WHERE id = $1 FOR UPDATE', [id])).rows[0]
    if (!book) return 0
    const shelves = (await c.query(
      `SELECT coalesce(l.code, '') AS code, i.quantity_on_hand AS quantity FROM "TD_book_inventory" i
         LEFT JOIN "MD_locations" l ON l.id = i.location_id WHERE i.book_id = $1 ORDER BY l.code`, [id])).rows
    const moves = (await c.query('SELECT count(*)::int AS n FROM "TD_stock_movements" WHERE book_id = $1', [id])).rows[0].n
    const counted = shelves.filter((s) => s.quantity != null)
    const archive = await archiveItem(c, 'book', id)
    await logDeletion(c, {
      type: 'book', id, by: req.user.name, movements: moves, snapshot: { ...archive.item, shelves, _archive: archive.rows },
      name: (book.title_th || book.title_en || book.title_jp || '') + (book.volume_label ? ' เล่ม ' + book.volume_label : ''),
      code: book.isbn, quantity: counted.length ? counted.reduce((n, s) => n + s.quantity, 0) : null,
      locations: shelves.filter((s) => s.code).map((s) => s.quantity != null ? `${s.code} (${s.quantity})` : s.code).join(', '),
    })
    for (const sql of [
      'DELETE FROM "TD_stock_movements" WHERE book_id = $1',
      'DELETE FROM "TD_stock_receipt_items" WHERE book_id = $1',
      'DELETE FROM "TD_price_history" WHERE book_id = $1',
      'DELETE FROM "TD_book_inventory" WHERE book_id = $1',
    ]) await c.query(sql, [id])
    return (await c.query('DELETE FROM "MD_books" WHERE id = $1', [id])).rowCount
  })
  if (!found) throw new HttpError(404, 'not found')
  res.status(204).end()
})
