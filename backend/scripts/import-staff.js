import { readFileSync } from 'node:fs'
import pg from 'pg'
import { databaseConfig } from '../src/database-config.js'
import { staffAccountsFromSheet } from '../src/lib/staff-auth.js'
import { loadStaffWorkbook } from '../src/lib/staff-workbook.js'

const tableNames = ['MD_Staff', 'MD_PersonInfo', 'MD_StaffType', 'MD_DashboardAccess', 'MD_DashboardAccess_Activity']
const migration = readFileSync(new URL('../migrations/003_staff_directory.sql', import.meta.url), 'utf8')

function cellValue(value, type) {
  if (!(value instanceof Date)) return value
  const iso = value.toISOString()
  if (type === 'date') return iso.slice(0, 10)
  if (type === 'time without time zone') return iso.slice(11, 23)
  return iso.slice(0, -1)
}

const client = new pg.Client(databaseConfig())
try {
  const workbook = await loadStaffWorkbook(process.argv[2])
  if (!tableNames.every(name => workbook.has(name))) throw new Error('The workbook is missing a staff sheet')
  staffAccountsFromSheet(workbook.get('MD_Staff'))

  await client.connect()
  await client.query('BEGIN')
  await client.query("SET LOCAL lock_timeout = '5s'")
  await client.query('SELECT pg_advisory_xact_lock(7002)')
  await client.query(migration)

  const imported = []
  for (const sheet of tableNames) {
    const table = 'staff_private.' + client.escapeIdentifier(sheet)
    await client.query(`LOCK TABLE ${table} IN SHARE ROW EXCLUSIVE MODE`)
    const { rows: [existing] } = await client.query(`SELECT EXISTS (SELECT FROM ${table}) AS populated`)
    if (existing.populated) throw new Error('The staff directory already has data. The import leaves existing rows intact')
    const { rows: fields } = await client.query(`
      SELECT column_name, data_type FROM information_schema.columns
      WHERE table_schema = 'staff_private' AND table_name = $1 AND is_identity = 'NO'
    `, [sheet])
    const columnTypes = new Map(fields.map(({ column_name, data_type }) => [column_name, data_type]))
    const { columns, records } = workbook.get(sheet)
    if (columns.length !== columnTypes.size || columns.some(column => !columnTypes.has(column))) {
      throw new Error(`Workbook columns do not match ${sheet}`)
    }
    const names = columns.map(column => client.escapeIdentifier(column)).join(', ')
    const values = records.map(record => Object.fromEntries(
      columns.map(column => [column, cellValue(record[column], columnTypes.get(column))]),
    ))
    const result = await client.query(
      `INSERT INTO ${table} (${names}) SELECT ${names} FROM jsonb_populate_recordset(NULL::${table}, $1::jsonb)`,
      [JSON.stringify(values)],
    )
    imported.push([sheet, result.rowCount])
  }

  await client.query('COMMIT')
  for (const [sheet, count] of imported) console.log(sheet, count)
} catch (error) {
  await client.query('ROLLBACK').catch(() => {})
  console.error('Staff import failed.', error.code || error.message)
  process.exitCode = 1
} finally {
  await client.end()
}
