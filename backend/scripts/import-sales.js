// Loads the sales report workbook into TD_sales_records, replacing what was there.
//   npm run db:import-sales --prefix backend                 check the file only, nothing is written
//   npm run db:import-sales --prefix backend -- --apply      write it
// Files (repository root, never committed): the report, and the original sales book for the lines left out of it.
import { fileURLToPath } from 'node:url'
import pg from 'pg'
import readWorkbook from 'read-excel-file/node'
import { databaseConfig } from '../src/database-config.js'
import { salesFromSheets } from '../src/lib/sales-workbook.js'

const at = (name) => fileURLToPath(new URL('../../' + name, import.meta.url))
const report = process.env.SALES_REPORT_XLSX || at('รายงานการขาย_Comic.xlsx')
const source = process.env.SALES_SOURCE_XLSX || at('Comic_selling.xlsx')
const apply = process.argv.includes('--apply')

const { records, checks, total } = salesFromSheets(await readWorkbook(report), await readWorkbook(source))
const count = (kind) => records.filter((r) => r.kind === kind).length
console.log({ rows: records.length, sale: count('sale'), no_price: count('no_price'), excluded: count('excluded'), checks: checks.length, total_baht: total })
if (!apply) {
  console.log('Checked only. Add --apply to write to the database in DATABASE_URL.')
} else {
  const client = new pg.Client(databaseConfig())
  try {
    await client.connect()
    await client.query('BEGIN')
    await client.query(`SET LOCAL lock_timeout = '5s'; SET LOCAL search_path = "DB_comic_inventory"`)
    await client.query('DELETE FROM "TD_sales_records"')
    const fields = ['kind', 'group_key', 'sold_on', 'paid_on', 'channel', 'category', 'title', 'quantity', 'amount', 'order_count', 'note', 'source_sheet', 'source_row']
    await client.query(
      `INSERT INTO "TD_sales_records" (${fields})
       SELECT ${fields} FROM jsonb_populate_recordset(NULL::"TD_sales_records", $1::jsonb) WITH ORDINALITY AS r ORDER BY ordinality`, [JSON.stringify(records)])
    const saved = (await client.query(`SELECT count(*)::int AS n, sum(amount) FILTER (WHERE kind = 'sale')::float AS baht FROM "TD_sales_records"`)).rows[0]
    if (saved.n !== records.length || Math.abs(saved.baht - total) > 0.005) throw new Error('Saved rows do not add up')
    await client.query(
      `INSERT INTO "SYS_settings" (key, value, updated_by) VALUES ('sales_report', $1::jsonb, 'import-sales')
       ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_by = EXCLUDED.updated_by, updated_at = now()`,
      [JSON.stringify({ checks, imported_at: new Date().toISOString() })])
    await client.query('COMMIT')
    console.log('Imported', saved)
  } catch (e) {
    await client.query('ROLLBACK').catch(() => {})
    console.error('Import failed, nothing was changed.', e.code ?? e.message)
    process.exitCode = 1
  } finally {
    await client.end()
  }
}
