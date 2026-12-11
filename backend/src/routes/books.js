import { Router } from 'express'
import { query, tx } from '../db.js'
import { BOOK_API_ENABLED, OPERATOR } from '../config.js'
import { HttpError, toId } from '../lib/http.js'
import { statusSql, stockList } from '../lib/stock.js'
import { identifyBook } from '../lib/ai.js'
import { newReceipt } from '../lib/receipts.js'

const ISBN_RE = /^([0-9]{13}|[0-9]{9}[0-9X])$/ // same rule as the books table

export const router = Router()

// One row per book with total quantity across shelves and the shelf holding the most copies
export const BOOKS_BASE = `
  SELECT id, isbn, title, title_jp, title_en, title_th, author_jp, author_en, author_th, publisher, volume, categories, cover_url, author, price, location_id, location_code, quantity, ${statusSql('quantity')} AS status
  FROM (
    SELECT bk.id, bk.isbn,
           coalesce(nullif(bk.title_jp, ''), nullif(bs.title_jp, '')) AS title_jp, coalesce(nullif(bk.title_en, ''), nullif(bs.title_en, '')) AS title_en,
           coalesce(nullif(bk.title_th, ''), nullif(bs.title_th, '')) AS title_th,
           bk.author_jp, bk.author_en, bk.author_th, bk.publisher,
           coalesce(nullif(bk.title_en, ''), nullif(bk.title_th, ''), nullif(bk.title_jp, ''), bs.title_en) AS title,
           CASE WHEN bk.volume_label ~ '^[0-9]+$' THEN bk.volume_label::int END AS volume,
           bk.categories, bk.cover_url, bk.price_thb AS price,
           coalesce(nullif(bk.author_en, ''), nullif(bk.author_th, ''), nullif(bk.author_jp, ''), '') AS author,
           (SELECT sum(i.quantity_on_hand)::int FROM book_inventory i WHERE i.book_id = bk.id) AS quantity,
           (SELECT l.id FROM book_inventory i JOIN locations l ON l.id = i.location_id WHERE i.book_id = bk.id
             ORDER BY i.quantity_on_hand DESC NULLS LAST LIMIT 1) AS location_id,
           (SELECT l.code FROM book_inventory i JOIN locations l ON l.id = i.location_id WHERE i.book_id = bk.id
             ORDER BY i.quantity_on_hand DESC NULLS LAST LIMIT 1) AS location_code
    FROM books bk LEFT JOIN book_sets bs ON bs.id = bk.book_set_id
  ) b`

router.get('/', async (req, res) => {
  res.json(await stockList(req, {
    base: BOOKS_BASE,
    search: (p) => `title ILIKE ${p} OR author ILIKE ${p} OR isbn ILIKE ${p}`,
    orders: { latest: 'id DESC', title: 'title, volume NULLS LAST, id', quantity: 'quantity ASC NULLS FIRST, id' },
  }))
})

// ---- receiving: ISBN lookup ----
const normIsbn = (s) => String(s ?? '').replace(/[\s-]/g, '').toUpperCase()

// Open Library lookup by ISBN. Only the ISBN leaves the server. Returns null when disabled, not found or unreachable.
async function bookApi(isbn) {
  if (!BOOK_API_ENABLED) return null
  try {
    const r = await fetch(`https://openlibrary.org/api/books?bibkeys=ISBN:${isbn}&format=json&jscmd=data`, { signal: AbortSignal.timeout(4000) })
    if (!r.ok) return null
    const d = (await r.json())[`ISBN:${isbn}`]
    if (!d?.title) return null
    return {
      title: d.title,
      author: d.authors?.[0]?.name ?? '',
      publisher: d.publishers?.[0]?.name ?? '',
      cover_url: d.cover?.large ?? d.cover?.medium ?? null,
    }
  } catch {
    return null
  }
}

// openBD (Japan's book database, no key needed) knows most books printed in Japan: title, author, publisher, sometimes a cover.
// Only the ISBN leaves the server. Returns null when not found or unreachable.
async function openBd(isbn) {
  if (!BOOK_API_ENABLED || !/^97[89]4/.test(isbn)) return null
  try {
    const r = await fetch(`https://api.openbd.jp/v1/get?isbn=${isbn}`, { signal: AbortSignal.timeout(4000) })
    const m = r.ok && (await r.json())?.[0]?.summary
    if (!m?.title) return null
    const [jp, en] = m.title.split(/\s+=\s+/) // "カリガリ! = KARI GARI! 3"
    const vol = (en ?? jp).match(/\s(\d{1,3})$/)?.[1] ?? ''
    const strip = (x) => (x ?? '').replace(/\s+\d{1,3}$/, '').trim()
    return {
      title_jp: strip(jp), title_en: strip(en), volume_label: m.volume || vol, series_jp: m.series || '',
      author: String(m.author ?? '').replace(/[／/].*$/, '').replace(/\s*,\s*/g, ' ').trim(), publisher: m.publisher ?? '', cover_url: m.cover || null,
    }
  } catch {
    return null
  }
}

// a cover that really exists (Open Library answers 404 when it has none)
async function olCover(isbn) {
  if (!BOOK_API_ENABLED) return null
  const url = `https://covers.openlibrary.org/b/isbn/${isbn}-L.jpg?default=false`
  try { return (await fetch(url, { method: 'HEAD', signal: AbortSignal.timeout(4000) })).ok ? url : null } catch { return null }
}

// "Chainsaw Man, Vol. 2" -> { name: "Chainsaw Man", volume: "2" }
function splitVolume(raw) {
  const m = raw.match(/^(.*?)[\s,:-]*(?:vol(?:ume)?\.?|#|no\.?|เล่ม(?:ที่)?)\s*(\d+)\s*$/i)
  return m ? { name: m[1].trim(), volume: m[2] } : { name: raw.trim(), volume: '' }
}

router.get('/lookup', async (req, res) => {
  const isbn = normIsbn(req.query.isbn)
  if (!ISBN_RE.test(isbn)) throw new HttpError(400, 'invalid isbn')
  const { rows } = await query(`SELECT * FROM (${BOOKS_BASE}) x WHERE isbn = $1`, [isbn])
  if (rows[0]) return res.json({ found: true, book: rows[0] })

  const hint = String(req.query.q ?? '').trim().slice(0, 200)
  const again = req.query.refresh === '1' // the user asked to search again
  const [ext, jp] = await Promise.all([bookApi(isbn), openBd(isbn)])
  const evidence = { open_library: ext, openbd: jp }
  const empty = { source: 'manual', cover_url: null, volume_label: '' }
  const split = ext ? splitVolume(ext.title) : { name: '', volume: '' }
  const base = ext ? { title_raw: ext.title, volume_label: split.volume, cover_url: ext.cover_url } : { ...empty, ...(jp && { title_raw: jp.title_jp, volume_label: jp.volume_label }) }
  // same series already registered? reuse its spelling of title / author / publisher
  if (ext && !again) {
    const s = (await seriesRows(`lower($1) LIKE lower(coalesce(bs.title_en, '')) || '%' AND bs.title_en IS NOT NULL`, [split.name]))[0]
    if (s) return res.json({ found: false, draft: { ...base, source: 'set', ...s, label: undefined } })
  }
  // otherwise ask Claude: it may recognise a registered series under a different spelling, or fill in a brand-new one
  // fill what the AI left blank from the databases (never overwrites a name taken from the shop's own series)
  const enrich = async (d, keepNames = false) => {
    const out = { ...d }
    const fill = (k, v) => { if (v && !out[k]) out[k] = v }
    if (!keepNames) { fill('author_jp', jp?.author); fill('title_jp', jp?.title_jp); fill('publisher', /^[\x20-\x7e]+$/.test(jp?.publisher ?? '') ? jp.publisher : '') }
    fill('author_jp', /[ぁ-んァ-ヶ一-龠]/.test(ext?.author ?? '') ? ext.author : '')
    if (!keepNames) { fill('author_en', ext?.author && !/[ぁ-んァ-ヶ一-龠]/.test(ext.author) ? ext.author : ''); fill('publisher', ext?.publisher) }
    fill('volume_label', jp?.volume_label)
    fill('cover_url', jp?.cover_url)
    if (!out.cover_url) out.cover_url = await olCover(isbn)
    return out
  }
  const all = await seriesRows()
  const ai = await identifyBook({ isbn, evidence, series: all, hint, deep: again })
  if (ai) {
    const volume = String(ai.volume_label || split.volume || '')
    const s = ai.series_label && all.find((x) => x.label === ai.series_label)
    if (s) return res.json({ found: false, draft: await enrich({ ...base, volume_label: volume, source: 'set', ...s, label: undefined }, true) })
    if (ai.title_en || ai.title_jp || ai.title_th) {
      const { series_label, confidence, ...names } = ai
      return res.json({ found: false, draft: await enrich({ ...base, ...names, volume_label: volume, source: 'ai', confidence }) })
    }
  }
  if (!ext) return res.json({ found: false, draft: await enrich({ ...base, ...(jp && { title_jp: jp.title_jp, title_en: jp.title_en }) }) })
  res.json({ found: false, draft: await enrich({ ...base, source: 'manual', title_en: split.name, author_en: ext.author, publisher: ext.publisher }) })
})

// One entry per series, using the names of its first registered book; longest series title first
async function seriesRows(where = 'TRUE', params = []) {
  const { rows } = await query(
    `SELECT DISTINCT ON (bs.id) coalesce(bs.title_en, bs.title_th, bs.title_jp) AS label,
            bs.title_jp, bs.title_en, bs.title_th, b.author_jp, b.author_en, b.author_th, b.publisher, length(bs.title_en) AS len
       FROM book_sets bs JOIN books b ON b.book_set_id = bs.id
      WHERE ${where}
      ORDER BY bs.id, b.id`,
    params,
  )
  return rows
    .sort((a, b) => (b.len ?? 0) - (a.len ?? 0))
    .map(({ len, ...r }) => Object.fromEntries(Object.entries(r).map(([k, v]) => [k, v ?? ''])))
}

router.get('/series', async (_req, res) => {
  const rows = await seriesRows()
  res.json(rows.sort((a, b) => a.label.localeCompare(b.label)))
})

// ---- receiving: confirm a batch (one transaction) ----
router.post('/receive', async (req, res) => {
  const items = req.body?.items
  if (!Array.isArray(items) || !items.length || items.length > 200) throw new HttpError(400, 'items required (1-200)')
  const clean = items.map((it, n) => {
    const isbn = normIsbn(it.isbn)
    const quantity = Number(it.quantity), cost = Number(it.cost_price), price = Number(it.sell_price)
    if (!ISBN_RE.test(isbn)) throw new HttpError(400, `item ${n + 1}: invalid isbn`)
    if (!Number.isInteger(quantity) || quantity < 1 || quantity > 9999) throw new HttpError(400, `item ${n + 1}: quantity must be 1-9999`)
    if (!(cost >= 0) || !(price > 0)) throw new HttpError(400, `item ${n + 1}: invalid cost or sell price`)
    const loc = it.location_id === '' || it.location_id == null ? null : toId(it.location_id)
    return { isbn, quantity, cost, price, loc, nb: it.new_book ?? null }
  })

  const out = await tx(async (c) => {
    await c.query('SELECT pg_advisory_xact_lock(7001)') // receipt numbers stay unique under concurrency
    const { no, id: receiptId } = await newReceipt(c, OPERATOR)
    let units = 0, totalCost = 0, newBooks = 0, priceChanges = 0

    for (const it of clean) {
      let book = (await c.query('SELECT id, price_thb FROM books WHERE isbn = $1', [it.isbn])).rows[0]
      if (!book) {
        if (!it.nb) throw new HttpError(400, `isbn ${it.isbn} is not registered and has no new_book data`)
        const nb = it.nb
        const names = [nb.title_en, nb.title_th, nb.title_jp].map((s) => String(s ?? '').trim())
        if (!names.some(Boolean)) throw new HttpError(400, `isbn ${it.isbn}: a title in at least one language is required`)
        // join the series with the same English title, or start a new one
        let setId = names[0] ? (await c.query('SELECT id FROM book_sets WHERE lower(title_en) = lower($1) LIMIT 1', [names[0]])).rows[0]?.id : null
        setId ??= (await c.query('INSERT INTO book_sets (title_en, title_th, title_jp) VALUES ($1, $2, $3) RETURNING id', names.map((s) => s || null))).rows[0].id
        book = (await c.query(
          `INSERT INTO books (book_set_id, isbn, title_en, title_th, title_jp, author_en, author_th, author_jp, publisher, volume_label, cover_url, price_thb)
           VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,NULL) RETURNING id, price_thb`,
          [setId, it.isbn, names[0] || null, names[1] || null, names[2] || null,
            nb.author_en || null, nb.author_th || null, nb.author_jp || null, nb.publisher || null, nb.volume_label || null, nb.cover_url || null],
        )).rows[0]
        newBooks++
      }
      if (book.price_thb !== it.price) {
        await c.query('INSERT INTO price_history (book_id, old_price, new_price) VALUES ($1,$2,$3)', [book.id, book.price_thb, it.price])
        await c.query('UPDATE books SET price_thb = $1 WHERE id = $2', [it.price, book.id])
        if (book.price_thb != null) priceChanges++
      }
      await c.query('INSERT INTO stock_receipt_items (receipt_id, book_id, location_id, quantity, cost_price) VALUES ($1,$2,$3,$4,$5)', [receiptId, book.id, it.loc, it.quantity, it.cost])
      await c.query(
        `INSERT INTO book_inventory (book_id, location_id, quantity_on_hand) VALUES ($1,$2,$3)
         ON CONFLICT ON CONSTRAINT book_inventory_book_location_unique
         DO UPDATE SET quantity_on_hand = coalesce(book_inventory.quantity_on_hand, 0) + EXCLUDED.quantity_on_hand, updated_at = now()`,
        [book.id, it.loc, it.quantity],
      )
      await c.query(
        `INSERT INTO stock_movements (activity, book_id, quantity, to_location_id, receipt_id, note, operator)
         VALUES ('receive', $1, $2, $3, $4, $5, $6)`,
        [book.id, it.quantity, it.loc, receiptId, `รับเข้าด้วยการสแกน ${no}`, OPERATOR],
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
  const isbn = normIsbn(req.query.isbn)
  if (!ISBN_RE.test(isbn)) throw new HttpError(400, 'invalid isbn')
  const book = (await query(`SELECT * FROM (${BOOKS_BASE}) x WHERE isbn = $1`, [isbn])).rows[0]
  if (!book) throw new HttpError(404, 'book not registered')
  const shelves = (await query(
    `SELECT l.id AS location_id, l.code, l.zone, i.quantity_on_hand AS quantity
       FROM book_inventory i JOIN locations l ON l.id = i.location_id
      WHERE i.book_id = $1 AND coalesce(i.quantity_on_hand, 0) > 0
      ORDER BY i.quantity_on_hand DESC, l.code`, [book.id])).rows
  res.json({ book, shelves })
})

const PURPOSES = ['sale', 'use', 'other']
router.post('/issue', async (req, res) => {
  const { isbn: rawIsbn, quantity: q, unit_price: p, purpose, note, location_id } = req.body ?? {}
  const isbn = normIsbn(rawIsbn)
  const quantity = Number(q), price = Number(p)
  if (!ISBN_RE.test(isbn)) throw new HttpError(400, 'invalid isbn')
  if (!Number.isInteger(quantity) || quantity < 1 || quantity > 9999) throw new HttpError(400, 'quantity must be 1-9999')
  if (!(price >= 0)) throw new HttpError(400, 'invalid price')
  if (!PURPOSES.includes(purpose)) throw new HttpError(400, 'invalid purpose')
  const text = String(note ?? '').trim()
  if (text.length > 100) throw new HttpError(400, 'note too long')

  const out = await tx(async (c) => {
    const book = (await c.query('SELECT id FROM books WHERE isbn = $1', [isbn])).rows[0]
    if (!book) throw new HttpError(404, 'book not registered')
    // the chosen shelf, or the one holding the most copies
    const inv = (await c.query(
      `SELECT id, location_id, quantity_on_hand FROM book_inventory
        WHERE book_id = $1 AND ($2::bigint IS NULL OR location_id = $2) AND coalesce(quantity_on_hand, 0) > 0
        ORDER BY quantity_on_hand DESC LIMIT 1 FOR UPDATE`,
      [book.id, location_id == null || location_id === '' ? null : toId(location_id)])).rows[0]
    if (!inv || inv.quantity_on_hand < quantity) throw new HttpError(409, `not enough stock (${inv?.quantity_on_hand ?? 0} left)`)
    const left = (await c.query('UPDATE book_inventory SET quantity_on_hand = quantity_on_hand - $1, updated_at = now() WHERE id = $2 RETURNING quantity_on_hand', [quantity, inv.id])).rows[0].quantity_on_hand
    await c.query(
      `INSERT INTO stock_movements (activity, book_id, quantity, from_location_id, unit_price, purpose, note, operator)
       VALUES ('issue', $1, $2, $3, $4, $5, $6, $7)`,
      [book.id, quantity, inv.location_id, price, purpose, text || null, OPERATOR])
    return { book_id: book.id, issued: quantity, left_on_shelf: left }
  })
  res.status(201).json(out)
})

router.get('/issues/recent', async (req, res) => {
  const limit = Math.min(50, Math.max(1, parseInt(req.query.limit, 10) || 5))
  const { rows } = await query(
    `SELECT m.id, m.occurred_at AS at, m.quantity, m.unit_price, m.purpose, coalesce(m.operator, '') AS operator,
            b.isbn, b.cover_url, b.volume_label,
            coalesce(nullif(b.title_en, ''), nullif(b.title_th, ''), nullif(b.title_jp, ''), bs.title_en) AS title,
            coalesce(nullif(b.title_jp, ''), bs.title_jp) AS title_jp, coalesce(nullif(b.title_en, ''), bs.title_en) AS title_en, coalesce(nullif(b.title_th, ''), bs.title_th) AS title_th
       FROM stock_movements m JOIN books b ON b.id = m.book_id LEFT JOIN book_sets bs ON bs.id = b.book_set_id
      WHERE m.activity = 'issue' ORDER BY m.occurred_at DESC, m.id DESC LIMIT $1`, [limit])
  res.json({ items: rows })
})

// ---- delete a book together with everything that points at it ----
router.delete('/:id', async (req, res) => {
  const id = toId(req.params.id)
  const found = await tx(async (c) => {
    for (const sql of [
      'DELETE FROM book_set_listing_books WHERE book_id = $1',
      'DELETE FROM stock_movements WHERE book_id = $1',
      'DELETE FROM stock_receipt_items WHERE book_id = $1',
      'DELETE FROM price_history WHERE book_id = $1',
      'DELETE FROM book_inventory WHERE book_id = $1',
    ]) await c.query(sql, [id])
    return (await c.query('DELETE FROM books WHERE id = $1', [id])).rowCount
  })
  if (!found) throw new HttpError(404, 'not found')
  res.status(204).end()
})
