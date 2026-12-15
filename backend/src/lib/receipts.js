import { HttpError } from './http.js'

// Serialize receipt numbers and hold selected shelves active until the batch commits.
export async function newReceipt(c, operator, items) {
  await c.query('SELECT pg_advisory_xact_lock(7001)')
  const shelves = [...new Set(items.map(item => item.loc).filter(id => id != null))]
  if (shelves.length) {
    const available = await c.query(
      `SELECT id FROM "MD_locations" WHERE id = ANY($1::bigint[]) AND status = 'active' ORDER BY id FOR SHARE`,
      [shelves])
    if (available.rowCount !== shelves.length) throw new HttpError(409, 'shelf unavailable')
  }
  const no = (await c.query(
    `SELECT 'RC' || to_char(now(), 'YYYYMMDD') || '-' || lpad((count(*) + 1)::text, greatest(3, length((count(*) + 1)::text)), '0') AS no
       FROM "TD_stock_receipts" WHERE received_at::date = now()::date`,
  )).rows[0].no
  const id = (await c.query('INSERT INTO "TD_stock_receipts" (receipt_no, operator) VALUES ($1, $2) RETURNING id', [no, operator])).rows[0].id
  return { no, id }
}
