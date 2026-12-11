// node scripts/db.js migrate | seed | reset
//   migrate  apply migrations/*.sql that are not applied yet
//   seed     load seeds/001_test_data.sql + 002_fill_details.sql (TEST DATA, clears the tables first)
//   reset    drop schema comic_inventory, then migrate + seed (dev only)
import { readdirSync, readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import pg from 'pg'

const root = fileURLToPath(new URL('..', import.meta.url))
const client = new pg.Client({ connectionString: process.env.DATABASE_URL })

// a migration that was already applied by hand (psql -f ...) is recognised by this probe
const probes = {
  '001_create_comic_inventory.sql': `SELECT to_regclass('comic_inventory.books') IS NOT NULL AS done`,
  '002_frontend_support.sql': `SELECT to_regclass('comic_inventory.stock_movements') IS NOT NULL AS done`,
  '003_issue_details.sql': `SELECT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'comic_inventory' AND table_name = 'stock_movements' AND column_name = 'purpose') AS done`,
  '004_location_capacity.sql': `SELECT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'comic_inventory' AND table_name = 'locations' AND column_name = 'capacity') AS done`,
  '005_card_stock.sql': `SELECT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'comic_inventory' AND table_name = 'cards' AND column_name = 'price_thb') AS done`,
}

async function migrate() {
  await client.query('CREATE TABLE IF NOT EXISTS public.schema_migrations (name text PRIMARY KEY, applied_at timestamptz NOT NULL DEFAULT now())')
  const applied = new Set((await client.query('SELECT name FROM public.schema_migrations')).rows.map((r) => r.name))
  for (const file of readdirSync(`${root}migrations`).filter((f) => f.endsWith('.sql')).sort()) {
    if (applied.has(file)) continue
    const probe = probes[file] && (await client.query(probes[file])).rows[0].done
    if (probe) console.log(`= ${file} (already in the database)`)
    else { await client.query(readFileSync(`${root}migrations/${file}`, 'utf8')); console.log(`+ ${file}`) }
    await client.query('INSERT INTO public.schema_migrations (name) VALUES ($1)', [file])
  }
}

const seed = async () => {
  for (const f of ['001_test_data.sql', '002_fill_details.sql']) { await client.query(readFileSync(`${root}seeds/${f}`, 'utf8')); console.log('+ seeds/' + f) }
}

const commands = {
  migrate,
  seed,
  async reset() {
    await client.query('DROP SCHEMA IF EXISTS comic_inventory CASCADE; DROP TABLE IF EXISTS public.schema_migrations')
    await migrate()
    await seed()
  },
}

const cmd = commands[process.argv[2]]
if (!cmd) { console.error('usage: node scripts/db.js migrate | seed | reset'); process.exit(1) }
await client.connect()
try { await cmd() } catch (e) { console.error(e.message); process.exitCode = 1 } finally { await client.end() }
