// Next receipt number of the day (RC<yyyymmdd>-NNN). Call inside a transaction that holds advisory lock 7001.
export async function newReceipt(c, operator) {
  const no = (await c.query(
    `SELECT 'RC' || to_char(now(), 'YYYYMMDD') || '-' || lpad((count(*) + 1)::text, 3, '0') AS no
       FROM stock_receipts WHERE received_at::date = now()::date`,
  )).rows[0].no
  const id = (await c.query('INSERT INTO stock_receipts (receipt_no, operator) VALUES ($1, $2) RETURNING id', [no, operator])).rows[0].id
  return { no, id }
}
