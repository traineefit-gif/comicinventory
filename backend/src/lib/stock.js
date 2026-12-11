import { query } from '../db.js'
import { LOW_STOCK_MAX } from '../config.js'
import { likeOf, paging } from './http.js'

// in_stock / low_stock / out_of_stock from a quantity column (NULL counts as out of stock)
export const statusSql = (col) =>
  `CASE WHEN coalesce(${col}, 0) = 0 THEN 'out_of_stock' WHEN ${col} <= ${LOW_STOCK_MAX} THEN 'low_stock' ELSE 'in_stock' END`

const STATUSES = ['in_stock', 'low_stock', 'out_of_stock']

/**
 * Shared list endpoint for books / cards / sets.
 * base: SQL for rows that already carry `quantity` and `status`
 * search: (placeholder) => SQL boolean using the placeholder, e.g. (p) => `title ILIKE ${p}`
 * orders: { latest, title, quantity } ORDER BY expressions
 */
export async function stockList(req, { base, search, orders, map = (r) => r }) {
  const { limit, offset } = paging(req.query, 10)
  const params = []
  let where = 'TRUE'
  const term = String(req.query.search ?? '').trim()
  if (term) {
    params.push(likeOf(term))
    where = `(${search('$1')})`
  }
  const counted = await query(
    `SELECT count(*)::int AS "all",
            count(*) FILTER (WHERE status = 'in_stock')::int AS in_stock,
            count(*) FILTER (WHERE status = 'low_stock')::int AS low_stock,
            count(*) FILTER (WHERE status = 'out_of_stock')::int AS out_of_stock
       FROM (${base}) x WHERE ${where}`,
    params,
  )
  const counts = counted.rows[0]
  const status = STATUSES.includes(req.query.status) ? req.query.status : null
  if (status) {
    params.push(status)
    where += ` AND status = $${params.length}`
  }
  const order = orders[req.query.sort] ?? orders.latest
  const rows = await query(`SELECT * FROM (${base}) x WHERE ${where} ORDER BY ${order} LIMIT ${limit} OFFSET ${offset}`, params)
  return { items: rows.rows.map(map), total: status ? counts[status] : counts.all, counts }
}

export const summaryOf = async (base) => {
  const { rows } = await query(
    `SELECT count(*)::int AS total,
            count(*) FILTER (WHERE status = 'in_stock')::int AS in_stock,
            count(*) FILTER (WHERE status = 'low_stock')::int AS low_stock,
            count(*) FILTER (WHERE status = 'out_of_stock')::int AS out_of_stock
       FROM (${base}) x`,
  )
  return rows[0]
}
