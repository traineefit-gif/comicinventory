import { Router } from 'express'
import { query } from '../db.js'
import { likeOf, paging } from '../lib/http.js'

export const router = Router()

// The deletion log, newest first: who deleted which book or card, and when (see migration 013).
router.get('/', async (req, res) => {
  const { limit, offset } = paging(req.query, 20, 100)
  const where = []
  const params = []
  const add = (sql, v) => { params.push(v); where.push(sql.replaceAll('?', `$${params.length}`)) }
  if (req.query.item_type === 'book' || req.query.item_type === 'card') add('item_type = ?', req.query.item_type)
  const search = typeof req.query.search === 'string' ? req.query.search.trim().slice(0, 100) : ''
  if (search) add("(name ILIKE ? OR coalesce(code, '') ILIKE ? OR deleted_by ILIKE ?)", likeOf(search))
  const w = where.length ? 'WHERE ' + where.join(' AND ') : ''
  const [rows, total] = await Promise.all([
    query(`SELECT id, item_type, item_id, name, code, quantity, locations, movements, snapshot->>'cover_url' AS cover_url, deleted_by, deleted_at
             FROM "TD_deletion_log" ${w} ORDER BY deleted_at DESC, id DESC LIMIT ${limit} OFFSET ${offset}`, params),
    query(`SELECT count(*)::int AS n FROM "TD_deletion_log" ${w}`, params),
  ])
  res.json({ items: rows.rows, total: total.rows[0].n })
})
