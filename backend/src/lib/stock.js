import { query } from '../db.js'
import { LOW_STOCK_MAX } from '../config.js'
import { likeOf, paging } from './http.js'

// in_stock / low_stock / out_of_stock / not_counted from a quantity column (NULL = stock not counted yet)
export const statusSql = (col, lowMax = LOW_STOCK_MAX) =>
  `CASE WHEN ${col} IS NULL THEN 'not_counted' WHEN ${col} = 0 THEN 'out_of_stock' WHEN ${col} <= ${lowMax} THEN 'low_stock' ELSE 'in_stock' END`

const STATUSES = ['in_stock', 'low_stock', 'out_of_stock', 'not_counted']

/**
 * Shared list endpoint for books / cards / sets.
 * base: SQL for rows that already carry `quantity` and `status`
 * search: (placeholder) => SQL boolean using the placeholder, e.g. (p) => `title ILIKE ${p}`
 * orders: { latest, title, quantity } ORDER BY expressions
 */
export async function stockList(req, { base, search, orders }) {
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
            count(*) FILTER (WHERE status = 'out_of_stock')::int AS out_of_stock,
            count(*) FILTER (WHERE status = 'not_counted')::int AS not_counted
       FROM (${base}) x WHERE ${where}`,
    params,
  )
  const counts = counted.rows[0]
  const status = STATUSES.includes(req.query.status) ? req.query.status : null
  if (status) {
    params.push(status)
    where += ` AND status = $${params.length}`
  }
  const order = Object.hasOwn(orders, req.query.sort) ? orders[req.query.sort] : orders.latest
  const rows = await query(`SELECT * FROM (${base}) x WHERE ${where} ORDER BY ${order} LIMIT ${limit} OFFSET ${offset}`, params)
  return { items: rows.rows, total: status ? counts[status] : counts.all, counts }
}

export const summaryOf = async (base) => {
  const { rows } = await query(
    `SELECT count(*)::int AS total,
            count(*) FILTER (WHERE status = 'in_stock')::int AS in_stock,
            count(*) FILTER (WHERE status = 'low_stock')::int AS low_stock,
            count(*) FILTER (WHERE status = 'out_of_stock')::int AS out_of_stock,
            count(*) FILTER (WHERE status = 'not_counted')::int AS not_counted
       FROM (${base}) x`,
  )
  return rows[0]
}
