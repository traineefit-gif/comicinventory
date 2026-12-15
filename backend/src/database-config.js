import { existsSync, readFileSync } from 'node:fs'

export function databaseConfig(raw = process.env.DATABASE_URL) {
  if (!raw || !URL.canParse(raw)) throw new Error('Set DATABASE_URL to a PostgreSQL URL')
  const url = new URL(raw)
  if (!['postgres:', 'postgresql:'].includes(url.protocol) || !url.hostname || url.pathname.length < 2) {
    throw new Error('Invalid PostgreSQL URL')
  }
  const local = ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname)
  if (['host', 'hostaddr', 'options', 'dbname', 'ssl', 'sslrootcert', 'sslcert', 'sslkey'].some(k => url.searchParams.has(k))) {
    throw new Error('Use URL authority for the database and DB_CA_FILE for a custom CA')
  }
  const mode = url.searchParams.get('sslmode')
  // Never let pg override the TLS configuration with a weaker URL setting.
  url.searchParams.delete('sslmode')
  const ssl = !local || (mode && mode !== 'disable')
  const localCA = new URL('../supabase-ca.crt', import.meta.url)
  const ca = process.env.DB_CA_FILE || (url.hostname.endsWith('.supabase.com') || url.hostname.endsWith('.supabase.co') ? localCA : null)
  if (process.env.DB_CA_FILE && !existsSync(ca)) throw new Error('DB_CA_FILE does not exist')
  return {
    connectionString: url.href,
    ssl: ssl ? { rejectUnauthorized: true, ...(ca && existsSync(ca) && { ca: readFileSync(ca) }) } : false,
    connectionTimeoutMillis: 8000,
    options: '-c search_path="DB_comic_inventory"',
  }
}
