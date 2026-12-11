import pg from 'pg'

// bigint (count, id) and numeric (prices) come back as strings by default
pg.types.setTypeParser(20, Number)
pg.types.setTypeParser(1700, parseFloat)

export const pool = new pg.Pool({
  connectionString: process.env.DATABASE_URL,
  options: '-c search_path=comic_inventory',
})

export const query = (text, params) => pool.query(text, params)

export async function tx(fn) {
  const client = await pool.connect()
  try {
    await client.query('BEGIN')
    const result = await fn(client)
    await client.query('COMMIT')
    return result
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {})
    throw err
  } finally {
    client.release()
  }
}
