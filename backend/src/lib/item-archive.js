import { HttpError } from './http.js'

// What a book or card delete removes, so the deletion log can put it all back.
// The archive is plain jsonb rows (to_jsonb), restored with jsonb_populate_record, so every type round-trips.
const SPECS = {
  book: { table: 'MD_books', key: 'book_id', code: 'isbn', rows: ['TD_book_inventory', 'TD_price_history', 'TD_stock_receipt_items', 'TD_stock_movements'] },
  card: { table: 'MD_cards', key: 'card_id', code: 'ean13', rows: ['TD_stock_receipt_items', 'TD_stock_movements'] },
}
const RESTORE_ORDER = ['TD_book_inventory', 'TD_price_history', 'TD_stock_receipt_items', 'TD_card_price_assessments', 'TD_stock_movements']

// The item row and every row that hangs off it, as they are now. Call before deleting, inside the same transaction;
// the log keeps { ...item, _archive: rows }.
export async function archiveItem(c, type, id) {
  const { table, key, rows } = SPECS[type]
  const item = (await c.query(`SELECT to_jsonb(t) AS row FROM "${table}" t WHERE id = $1`, [id])).rows[0]?.row
  const all = async (sql) => (await c.query(`SELECT coalesce(jsonb_agg(to_jsonb(t) ORDER BY t.id), '[]') AS rows FROM ${sql}`, [id])).rows[0].rows
  const archive = {}
  for (const name of rows) archive[name] = await all(`"${name}" t WHERE t.${key} = $1`)
  // Price assessments go with their receipt items (ON DELETE CASCADE).
  archive.TD_card_price_assessments = await all(
    `"TD_card_price_assessments" t WHERE t.receipt_item_id IN (SELECT id FROM "TD_stock_receipt_items" WHERE ${key} = $1)`)
  return { item, rows: archive }
}

const columnCache = new Map()
async function columns(c, table) {
  if (!columnCache.has(table)) {
    const r = await c.query(
      `SELECT column_name FROM information_schema.columns
        WHERE table_schema = current_schema() AND table_name = $1 AND is_generated = 'NEVER'`, [table])
    columnCache.set(table, r.rows.map((x) => x.column_name))
  }
  return columnCache.get(table)
}

// Insert one archived row with its old id. Only columns the archive has are written, so later columns keep their defaults.
async function insertRow(c, table, row) {
  const cols = (await columns(c, table)).filter((k) => k in row).map((k) => `"${k}"`).join(', ')
  await c.query(
    `INSERT INTO "${table}" (${cols}) OVERRIDING SYSTEM VALUE SELECT ${cols} FROM jsonb_populate_record(NULL::"${table}", $1::jsonb)`,
    [JSON.stringify(row)])
}

async function existing(c, table, ids) {
  const want = [...new Set(ids.filter((v) => v != null).map(Number))]
  if (!want.length) return new Set()
  return new Set((await c.query(`SELECT id FROM "${table}" WHERE id = ANY($1::bigint[])`, [want])).rows.map((r) => Number(r.id)))
}

// Same shelf twice after a gone shelf became "no shelf": add the counts together.
function mergeShelves(rows) {
  const byShelf = new Map()
  for (const row of rows) {
    const k = String(row.location_id)
    const seen = byShelf.get(k)
    if (!seen) { byShelf.set(k, { ...row }); continue }
    if (row.quantity_on_hand != null) seen.quantity_on_hand = (seen.quantity_on_hand ?? 0) + row.quantity_on_hand
  }
  return [...byShelf.values()]
}

// Put a deleted item back from its log line. Shelves, receipts or series deleted since then are dropped from the
// restored rows (set to none), and a receipt line whose receipt is gone is left out with its price assessment.
export async function restoreItem(c, entry) {
  const spec = SPECS[entry.item_type]
  const snapshot = entry.snapshot || {}
  // The log line holds the item row itself plus _archive (rows); older lines have no _archive.
  const { _archive, shelves: _shown, location_code: _code, ...item } = snapshot
  const rows = _archive ?? {}
  if (Number(item.id) !== Number(entry.item_id)) throw new HttpError(422, 'nothing to restore')
  if ((await c.query(`SELECT 1 FROM "${spec.table}" WHERE id = $1`, [item.id])).rowCount) throw new HttpError(409, 'already restored')
  if (item[spec.code]) {
    const taken = (await c.query(`SELECT id FROM "${spec.table}" WHERE ${spec.code} = $1`, [item[spec.code]])).rows[0]
    if (taken) throw new HttpError(409, 'code taken')
  }

  const list = (name) => rows[name] ?? []
  const locationIds = [item.location_id]
  for (const name of RESTORE_ORDER) for (const r of list(name)) locationIds.push(r.location_id, r.from_location_id, r.to_location_id)
  const shelves = await existing(c, 'MD_locations', locationIds)
  const receipts = await existing(c, 'TD_stock_receipts', [...list('TD_stock_receipt_items'), ...list('TD_stock_movements')].map((r) => r.receipt_id))
  const shelf = (v) => (v != null && shelves.has(Number(v)) ? v : null)

  if (entry.item_type === 'book' && item.book_set_id != null && !(await existing(c, 'MD_book_sets', [item.book_set_id])).size) item.book_set_id = null
  if (entry.item_type === 'card') {
    if (item.card_set_id != null && !(await existing(c, 'MD_card_sets', [item.card_set_id])).size) item.card_set_id = null
    if ('location_id' in item) item.location_id = shelf(item.location_id)
  }
  await insertRow(c, spec.table, item)

  const receiptItems = list('TD_stock_receipt_items').filter((r) => receipts.has(Number(r.receipt_id)))
  const keptItems = new Set(receiptItems.map((r) => Number(r.id)))
  const fixed = {
    TD_book_inventory: mergeShelves(list('TD_book_inventory').map((r) => ({ ...r, location_id: shelf(r.location_id) }))),
    TD_price_history: list('TD_price_history'),
    TD_stock_receipt_items: receiptItems.map((r) => ({ ...r, location_id: shelf(r.location_id) })),
    TD_card_price_assessments: list('TD_card_price_assessments').filter((r) => keptItems.has(Number(r.receipt_item_id))),
    TD_stock_movements: list('TD_stock_movements').map((r) => ({
      ...r, from_location_id: shelf(r.from_location_id), to_location_id: shelf(r.to_location_id),
      receipt_id: r.receipt_id != null && receipts.has(Number(r.receipt_id)) ? r.receipt_id : null,
    })),
  }
  let restored = 0
  for (const name of RESTORE_ORDER) for (const r of fixed[name]) { await insertRow(c, name, r); restored++ }
  return { id: Number(item.id), type: entry.item_type, rows: restored }
}
