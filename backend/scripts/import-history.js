// Past Shopee sales from the checked workbook → movement history. Stock counts are never changed.
//   npm run db:import-history --prefix backend                 check the file only, nothing is written
//   npm run db:import-history --prefix backend -- --apply      write it (replaces what an earlier import wrote)
//   npm run db:import-history --prefix backend -- --remove     take every imported row out again
// File (repository root, never committed): ตรวจจับคู่เบิกย้อนหลัง_Comic.xlsx
import { fileURLToPath } from 'node:url'
import pg from 'pg'
import readWorkbook from 'read-excel-file/node'
import { databaseConfig } from '../src/database-config.js'
import { historyFromSheets, historyRows } from '../src/lib/history-workbook.js'
import { cutStart } from '../src/lib/shopee-cut.js'

const file = process.env.HISTORY_XLSX || fileURLToPath(new URL('../../ตรวจจับคู่เบิกย้อนหลัง_Comic.xlsx', import.meta.url))
const args = process.argv.slice(2)
if (args.length > 1 || (args[0] && !['--apply', '--remove'].includes(args[0]))) {
  console.error('Use --apply or --remove, or nothing to check the file.')
  process.exit(1)
}
const [mode] = args

const client = new pg.Client(databaseConfig())
const all = async (sql, params) => (await client.query(sql, params)).rows
// everything the import must leave as it is: the counts and every real movement
const untouched = async () => JSON.stringify((await all(`SELECT
  (SELECT md5(string_agg(i::text, ',' ORDER BY i.id)) FROM "TD_book_inventory" i) AS books,
  (SELECT md5(string_agg(c.id || ':' || coalesce(c.quantity_on_hand, -1), ',' ORDER BY c.id)) FROM "MD_cards" c) AS cards,
  (SELECT md5(string_agg(m::text, ',' ORDER BY m.id)) FROM "TD_stock_movements" m WHERE NOT m.history_only) AS moves`))[0])

try {
  await client.connect()
  await client.query(mode ? 'BEGIN' : 'BEGIN READ ONLY')
  await client.query(`SET LOCAL lock_timeout = '5s'; SET LOCAL search_path = "DB_comic_inventory"`)
  // staff wait for the few seconds this takes, so a sale made meanwhile is not mistaken for a change by the import
  if (mode) await client.query('LOCK TABLE "TD_book_inventory", "MD_cards", "TD_stock_movements" IN SHARE ROW EXCLUSIVE MODE')
  let rows = []
  if (mode !== '--remove') {
    const { lines, ...counts } = historyFromSheets(await readWorkbook(file))
    const found = historyRows(lines,
      await all(`SELECT o.order_sn, o.direction, o.status, o.ordered_at,
                        (SELECT coalesce(sum((it->>'price')::numeric * (it->>'quantity')::int), 0) FROM jsonb_array_elements(o.items) it) AS gross
                   FROM "TD_shopee_orders" o WHERE o.order_sn = ANY($1)`, [[...new Set(lines.map((l) => l.order_sn))]]),
      await all('SELECT id, isbn FROM "MD_books"'),
      await all('SELECT id, title, set_code, product_type, ean13 FROM "MD_cards" ORDER BY id'), cutStart())
    rows = found.rows
    const baht = Math.round(rows.reduce((s, r) => s + r.quantity * r.unit_price * 100, 0)) / 100
    console.log({ rows: rows.length, copies: rows.reduce((s, r) => s + r.quantity, 0), orders: new Set(rows.map((r) => r.order_sn)).size, baht,
      cards: rows.reduce((s, r) => s + (r.card_id ? r.quantity : 0), 0),
      marked_wrong: counts.wrong, remarks_unanswered: counts.unchecked, still_without_an_item: counts.open })
    if (found.problems.length) {
      console.error(found.problems.slice(0, 20).join('\n'))
      throw new Error(`${found.problems.length} problems in the file`)
    }
    if (!rows.length) throw new Error('No lines to import')
  }
  if (!mode) {
    await client.query('ROLLBACK')
    console.log('Checked only. Add --apply to write to the database in DATABASE_URL.')
  } else {
    const before = await untouched()
    const gone = (await client.query('DELETE FROM "TD_stock_movements" WHERE history_only')).rowCount
    if (rows.length) {
      const saved = await client.query(
        `INSERT INTO "TD_stock_movements" (activity, book_id, card_id, quantity, unit_price, purpose, note, operator, issue_channel, occurred_at, history_only)
         SELECT 'issue', r.book_id, r.card_id, r.quantity, r.unit_price, 'sale', r.note, r.operator, 'shopee', r.occurred_at, true
           FROM jsonb_to_recordset($1::jsonb) AS r(book_id bigint, card_id bigint, quantity int, unit_price numeric, note text, operator text, occurred_at timestamptz)
          ORDER BY r.occurred_at, r.note, r.book_id, r.card_id`, [JSON.stringify(rows)])
      if (saved.rowCount !== rows.length) throw new Error('Not every row was saved')
    }
    if (await untouched() !== before) throw new Error('Stock would have changed')
    await client.query('COMMIT')
    console.log(`Done: ${gone} earlier rows removed, ${rows.length} written. Stock counts are unchanged.`)
  }
} catch (e) {
  await client.query('ROLLBACK').catch(() => {})
  console.error('Nothing was changed.', e.code ?? e.message)
  process.exitCode = 1
} finally {
  await client.end()
}
