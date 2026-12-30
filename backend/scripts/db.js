import { readFileSync } from 'node:fs'
import pg from 'pg'
import { databaseConfig } from '../src/database-config.js'

const sql = readFileSync(new URL('../schema.sql', import.meta.url), 'utf8')
const issueChannelSql = readFileSync(new URL('../migrations/001_issue_channel.sql', import.meta.url), 'utf8')
const cardCollectionSql = readFileSync(new URL('../migrations/002_card_collection.sql', import.meta.url), 'utf8')
const staffDirectorySql = readFileSync(new URL('../migrations/003_staff_directory.sql', import.meta.url), 'utf8')
const bookMetadataSql = readFileSync(new URL('../migrations/004_book_metadata.sql', import.meta.url), 'utf8')
const sharedSessionsSql = readFileSync(new URL('../migrations/005_shared_sessions.sql', import.meta.url), 'utf8')
const cardSetsSql = readFileSync(new URL('../migrations/006_card_sets.sql', import.meta.url), 'utf8')
const cardProductsSql = readFileSync(new URL('../migrations/007_card_products.sql', import.meta.url), 'utf8')
const cardIdentitySql = readFileSync(new URL('../migrations/008_card_identity.sql', import.meta.url), 'utf8')
const cardProductCodeSql = readFileSync(new URL('../migrations/009_card_product_code.sql', import.meta.url), 'utf8')
const bookCostSql = readFileSync(new URL('../migrations/010_book_cost.sql', import.meta.url), 'utf8')
const shopeeOrdersSql = readFileSync(new URL('../migrations/011_shopee_orders.sql', import.meta.url), 'utf8')
const dropListingsSql = readFileSync(new URL('../migrations/012_drop_book_set_listings.sql', import.meta.url), 'utf8')
const deletionLogSql = readFileSync(new URL('../migrations/013_deletion_log.sql', import.meta.url), 'utf8')
const deletionRestoreSql = readFileSync(new URL('../migrations/014_deletion_restore.sql', import.meta.url), 'utf8')
const foreignKeyIndexesSql = readFileSync(new URL('../migrations/015_foreign_key_indexes.sql', import.meta.url), 'utf8')
const shopSettingsSql = readFileSync(new URL('../migrations/016_shop_settings.sql', import.meta.url), 'utf8')
const salesRecordsSql = readFileSync(new URL('../migrations/017_sales_records.sql', import.meta.url), 'utf8')
const historyOnlySql = readFileSync(new URL('../migrations/018_history_only_movements.sql', import.meta.url), 'utf8')
const cmd = process.argv[2]
const config = databaseConfig()
const url = new URL(config.connectionString)
const localDev = ['127.0.0.1', '[::1]'].includes(url.hostname) && /^\/[a-zA-Z0-9_]+_(dev|test)$/.test(url.pathname)
if (!['migrate', 'reset'].includes(cmd) || (cmd === 'reset' && (
  process.env.NODE_ENV !== 'development' || !localDev || process.argv[3] !== '--confirm=' + url.pathname.slice(1)
))) {
  console.error('Use db:migrate. Reset requires explicit confirmation and a local development/test database.')
  process.exit(1)
}

// Baseline v1. Check required columns and named constraints before accepting an existing schema.
// Objects that a later migration drops (012: book set listings) are not required.
const DROPPED_TABLES = new Set(['MD_book_set_listings', 'MD_book_set_listing_books'])
const DROPPED_COLUMNS = new Set(['TD_stock_movements.book_set_listing_id'])
const droppedConstraint = (name) => name.startsWith('book_set_listing') || name === 'stock_movements_book_set_listing_id_fkey'
async function checkBaseline(client) {
  const columns = await client.query(`SELECT table_name, column_name FROM information_schema.columns WHERE table_schema='DB_comic_inventory'`)
  const actual = new Set(columns.rows.map(r => r.table_name + '.' + r.column_name))
  for (const [, table, body] of sql.matchAll(/CREATE TABLE "DB_comic_inventory"\."(\w+)" \(([\s\S]*?)\n\);/g)) {
    if (DROPPED_TABLES.has(table)) continue
    for (const [, name] of body.matchAll(/^    (\w+) /gm)) {
      if (name !== 'CONSTRAINT' && !DROPPED_COLUMNS.has(table + '.' + name) && !actual.has(table + '.' + name)) throw new Error('Schema mismatch')
    }
  }
  const constraints = await client.query(`SELECT conname FROM pg_constraint WHERE connamespace = '"DB_comic_inventory"'::regnamespace AND convalidated`)
  const names = new Set(constraints.rows.map(r => r.conname))
  for (const [, name] of sql.matchAll(/CONSTRAINT (\w+) /g)) {
    if (!droppedConstraint(name) && !names.has(name)) throw new Error('Schema mismatch')
  }
  await client.query('SELECT id, code, zone, floor, status FROM "SD_locations_status" LIMIT 0')
}

const client = new pg.Client(config)
try {
  await client.connect()
  await client.query('BEGIN')
  await client.query("SET LOCAL lock_timeout = '5s'")
  await client.query('SELECT pg_advisory_xact_lock(7002)')
  if (cmd === 'reset') {
    const { rows } = await client.query('SELECT current_database() AS db, inet_server_addr() AS host')
    if (rows[0].db !== url.pathname.slice(1) || !['127.0.0.1', '::1'].includes(rows[0].host)) throw new Error('Unsafe reset target')
    await client.query('DROP SCHEMA IF EXISTS "DB_comic_inventory" CASCADE')
  }
  const exists = (await client.query("SELECT 1 FROM pg_namespace WHERE nspname='DB_comic_inventory'")).rowCount
  if (!exists) {
    await client.query(sql)
    await client.query('SET LOCAL search_path = "DB_comic_inventory"')
    await client.query("SET LOCAL lock_timeout = '5s'") // baseline resets lock_timeout
  }
  await checkBaseline(client)
  await client.query(issueChannelSql)
  await client.query(cardCollectionSql)
  await client.query(staffDirectorySql)
  await client.query(bookMetadataSql)
  await client.query(sharedSessionsSql)
  await client.query(cardSetsSql)
  await client.query(cardProductsSql)
  await client.query(cardIdentitySql)
  await client.query(cardProductCodeSql)
  await client.query(bookCostSql)
  await client.query(shopeeOrdersSql)
  await client.query(dropListingsSql)
  await client.query(deletionLogSql)
  await client.query(deletionRestoreSql)
  await client.query(foreignKeyIndexesSql)
  await client.query(shopSettingsSql)
  await client.query(salesRecordsSql)
  await client.query(historyOnlySql)
  await client.query('COMMIT')
  console.log(exists ? 'Baseline v1 checked and migrations applied' : 'Baseline v1 and migrations installed')
} catch (e) {
  await client.query('ROLLBACK').catch(() => {})
  console.error('Database migration failed. Check connectivity, locks and schema before retrying.', e.code ?? e.name)
  process.exitCode = 1
} finally {
  await client.end()
}
