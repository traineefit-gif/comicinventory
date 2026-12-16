import pg from 'pg'
import { databaseConfig } from './database-config.js'
import { DB_POOL_MAX } from './config.js'

// bigint (count, id) and numeric (prices) come back as strings by default
pg.types.setTypeParser(20, Number)
pg.types.setTypeParser(1700, parseFloat)

export const pool = new pg.Pool({
  ...databaseConfig(),
  max: DB_POOL_MAX,
  idleTimeoutMillis: 30000,
  statement_timeout: 20000,
  idle_in_transaction_session_timeout: 30000,
})
pool.on('error', (err) => console.error('Idle database connection failed', err.code ?? err.name))

export const query = (text, params) => pool.query(text, params)

export async function tx(fn) {
  const client = await pool.connect()
  let discard = false
  try {
    await client.query('BEGIN')
    const result = await fn(client)
    await client.query('COMMIT')
    return result
  } catch (err) {
    await client.query('ROLLBACK').catch(() => { discard = true })
    throw err
  } finally {
    client.release(discard)
  }
}
