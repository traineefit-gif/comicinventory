import { createHash } from 'node:crypto'
import { mkdirSync } from 'node:fs'
import { dirname } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { fileURLToPath } from 'node:url'
import { SESSION_IDLE_MS, SESSION_MAX_MS } from '../config.js'

const defaultPath = fileURLToPath(new URL('../../.data/sessions.sqlite', import.meta.url))
const hashToken = token => typeof token === 'string' && /^[\w-]{43}$/.test(token)
  ? createHash('sha256').update(token).digest('hex')
  : null

export function openSessionStore(accounts, path = process.env.SESSION_DB_PATH || defaultPath) {
  if (path !== ':memory:') mkdirSync(dirname(path), { recursive: true, mode: 0o700 })
  const db = new DatabaseSync(path)
  db.exec(`
    PRAGMA busy_timeout = 5000;
    CREATE TABLE IF NOT EXISTS sessions (
      token_hash TEXT PRIMARY KEY,
      account_id TEXT NOT NULL
    ) STRICT;
  `)
  // SQLite v2 is additive. Older builds can still insert rows without timestamps.
  // Start the lifetime of legacy sessions once, at the first upgrade.
  db.exec('BEGIN IMMEDIATE')
  try {
    const columns = db.prepare('PRAGMA table_info(sessions)').all().map(row => row.name)
    if (!columns.includes('issued_at')) db.exec('ALTER TABLE sessions ADD COLUMN issued_at INTEGER')
    if (!columns.includes('last_seen')) db.exec('ALTER TABLE sessions ADD COLUMN last_seen INTEGER')
    const now = Date.now()
    db.prepare(`UPDATE sessions SET issued_at = coalesce(issued_at, ?), last_seen = coalesce(last_seen, ?)
                WHERE issued_at IS NULL OR last_seen IS NULL`).run(now, now)
    db.exec('COMMIT')
  } catch (error) {
    db.exec('ROLLBACK')
    db.close()
    throw error
  }
  const read = db.prepare('SELECT account_id, issued_at, last_seen FROM sessions WHERE token_hash = ?')
  const touch = db.prepare('UPDATE sessions SET last_seen = ? WHERE token_hash = ?')
  const prune = db.prepare('DELETE FROM sessions WHERE issued_at <= ? OR last_seen <= ?')
  const remove = db.prepare('DELETE FROM sessions WHERE token_hash = ?')
  const insert = db.prepare('INSERT INTO sessions (token_hash, account_id, issued_at, last_seen) VALUES (?, ?, ?, ?)')
  const revoke = db.prepare('DELETE FROM sessions WHERE account_id = ?')
  for (const { account_id } of db.prepare('SELECT DISTINCT account_id FROM sessions').all()) {
    if (!accounts.has(account_id)) revoke.run(account_id)
  }

  return {
    user(token) {
      const hash = hashToken(token)
      const row = hash && read.get(hash)
      if (!row) return null
      const now = Date.now()
      if (now - row.issued_at >= SESSION_MAX_MS || now - row.last_seen >= SESSION_IDLE_MS) {
        remove.run(hash)
        return null
      }
      if (now > row.last_seen) touch.run(now, hash)
      return accounts.get(row.account_id)
    },
    replace(token, previous, accountId) {
      db.exec('BEGIN IMMEDIATE')
      try {
        const oldHash = hashToken(previous)
        if (oldHash) remove.run(oldHash)
        const now = Date.now()
        prune.run(now - SESSION_MAX_MS, now - SESSION_IDLE_MS)
        insert.run(hashToken(token), accountId, now, now)
        db.exec('COMMIT')
      } catch (error) {
        db.exec('ROLLBACK')
        throw error
      }
    },
    delete(token) {
      const hash = hashToken(token)
      if (hash) remove.run(hash)
    },
    revokeAccount(accountId) { revoke.run(accountId) },
    close() { db.close() },
  }
}
