import { createHash } from 'node:crypto'
import { SESSION_IDLE_MS, SESSION_MAX_MS } from '../config.js'

// Shared state for serverless hosting (Vercel), where each request may reach a different
// instance and the filesystem does not persist. Tables come from migrations/005_shared_sessions.sql.
const T = '"DB_comic_inventory"'
const sha256 = value => createHash('sha256').update(value).digest('hex')
const hashToken = token => typeof token === 'string' && /^[\w-]{43}$/.test(token) ? sha256(token) : null

async function db() {
  return (await import('../db.js')).pool
}

export async function openPgSessionStore(accounts) {
  const pool = await db()
  // Same rule as the SQLite store: drop sessions of accounts that no longer exist.
  await pool.query(`DELETE FROM ${T}."SYS_sessions" WHERE NOT (account_id = ANY($1::text[]))`, [[...accounts.keys()]])

  return {
    async user(token) {
      const hash = hashToken(token)
      if (!hash) return null
      const { rows: [row] } = await pool.query(
        `SELECT account_id, issued_at, last_seen FROM ${T}."SYS_sessions" WHERE token_hash = $1`, [hash])
      if (!row) return null
      const now = Date.now()
      if (now - row.issued_at >= SESSION_MAX_MS || now - row.last_seen >= SESSION_IDLE_MS) {
        await pool.query(`DELETE FROM ${T}."SYS_sessions" WHERE token_hash = $1`, [hash])
        return null
      }
      if (now > row.last_seen) {
        await pool.query(`UPDATE ${T}."SYS_sessions" SET last_seen = $1 WHERE token_hash = $2`, [now, hash])
      }
      return accounts.get(row.account_id)
    },
    async replace(token, previous, accountId) {
      const now = Date.now()
      const oldHash = hashToken(previous)
      await pool.query(`WITH
        removed AS (DELETE FROM ${T}."SYS_sessions" WHERE token_hash = $1 OR issued_at <= $2 OR last_seen <= $3)
        INSERT INTO ${T}."SYS_sessions" (token_hash, account_id, issued_at, last_seen) VALUES ($4, $5, $6, $6)`,
      [oldHash, now - SESSION_MAX_MS, now - SESSION_IDLE_MS, hashToken(token), accountId, now])
    },
    async delete(token) {
      const hash = hashToken(token)
      if (hash) await pool.query(`DELETE FROM ${T}."SYS_sessions" WHERE token_hash = $1`, [hash])
    },
    async revokeAccount(accountId) {
      await pool.query(`DELETE FROM ${T}."SYS_sessions" WHERE account_id = $1`, [accountId])
    },
    close() {},
  }
}

// One-time nonces for Google Sign-In.
export function pgChallengeStore(capacity) {
  return {
    async create(nonce, expires) {
      const pool = await db()
      const { rows } = await pool.query(`WITH
        expired AS (DELETE FROM ${T}."SYS_login_challenges" WHERE expires_at <= $3)
        INSERT INTO ${T}."SYS_login_challenges" (nonce_hash, expires_at)
        SELECT $1, $2 WHERE (SELECT count(*) FROM ${T}."SYS_login_challenges" WHERE expires_at > $3) < $4
        RETURNING 1`,
      [sha256(nonce), expires, Date.now(), capacity])
      return rows.length === 1
    },
    async valid(nonce) {
      if (typeof nonce !== 'string' || !nonce) return false
      const pool = await db()
      const { rows } = await pool.query(
        `SELECT 1 FROM ${T}."SYS_login_challenges" WHERE nonce_hash = $1 AND expires_at > $2`, [sha256(nonce), Date.now()])
      return rows.length === 1
    },
    async delete(nonce) {
      if (typeof nonce !== 'string' || !nonce) return
      const pool = await db()
      await pool.query(`DELETE FROM ${T}."SYS_login_challenges" WHERE nonce_hash = $1`, [sha256(nonce)])
    },
  }
}

// express-rate-limit store, so login limits hold across serverless instances.
export class PgRateLimitStore {
  localKeys = false
  constructor(prefix) { this.prefix = prefix }
  init(options) { this.windowMs = options.windowMs }
  async increment(key) {
    const pool = await db()
    const now = Date.now()
    const { rows: [row] } = await pool.query(`INSERT INTO ${T}."SYS_rate_limits" AS r (key, hits, reset_at)
      VALUES ($1, 1, $2)
      ON CONFLICT (key) DO UPDATE SET
        hits = CASE WHEN r.reset_at <= $3 THEN 1 ELSE r.hits + 1 END,
        reset_at = CASE WHEN r.reset_at <= $3 THEN $2 ELSE r.reset_at END
      RETURNING hits, reset_at`, [this.prefix + key, now + this.windowMs, now])
    // Occasionally clear old windows so the table stays small.
    if (Math.random() < 0.01) pool.query(`DELETE FROM ${T}."SYS_rate_limits" WHERE reset_at <= $1`, [now]).catch(() => {})
    return { totalHits: row.hits, resetTime: new Date(row.reset_at) }
  }
  async decrement(key) {
    const pool = await db()
    await pool.query(`UPDATE ${T}."SYS_rate_limits" SET hits = greatest(hits - 1, 0) WHERE key = $1`, [this.prefix + key])
  }
  async resetKey(key) {
    const pool = await db()
    await pool.query(`DELETE FROM ${T}."SYS_rate_limits" WHERE key = $1`, [this.prefix + key])
  }
}
