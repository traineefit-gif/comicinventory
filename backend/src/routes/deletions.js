import { Router } from 'express'
import { query, tx } from '../db.js'
import { HttpError, likeOf, paging, toId } from '../lib/http.js'
import { restoreItem } from '../lib/item-archive.js'
import { namesForNickname, staffNicknames, withNickname } from '../lib/staff-nicknames.js'

export const router = Router()

// The deletion log, newest first: who deleted which book or card, and when (see migration 013).
router.get('/', async (req, res) => {
  const { limit, offset } = paging(req.query, 20, 100)
  const where = []
  const params = []
  const add = (sql, v) => { params.push(v); where.push(sql.replaceAll('?', `$${params.length}`)) }
  if (req.query.item_type === 'book' || req.query.item_type === 'card') add('item_type = ?', req.query.item_type)
  const search = typeof req.query.search === 'string' ? req.query.search.trim().slice(0, 100) : ''
  const nicks = await staffNicknames()
  if (search) {
    add("(name ILIKE ? OR coalesce(code, '') ILIKE ? OR deleted_by ILIKE ?", likeOf(search))
    params.push(namesForNickname(nicks, search))
    where[where.length - 1] += ` OR deleted_by = ANY($${params.length}::text[]))`
  }
  const w = where.length ? 'WHERE ' + where.join(' AND ') : ''
  const [rows, total] = await Promise.all([
    query(`SELECT id, item_type, item_id, name, code, quantity, locations, movements, snapshot->>'cover_url' AS cover_url, deleted_by, deleted_at,
                    restored_by, restored_at, snapshot ? '_archive' AS full_restore
             FROM "TD_deletion_log" ${w} ORDER BY deleted_at DESC, id DESC LIMIT ${limit} OFFSET ${offset}`, params),
    query(`SELECT count(*)::int AS n FROM "TD_deletion_log" ${w}`, params),
  ])
  res.json({ items: rows.rows.map((r) => withNickname(nicks, r, 'deleted_by', 'restored_by')), total: total.rows[0].n })
})

// Put a deleted book or card back, with the stock and history the delete removed (migration 014 marks the line).
router.post('/:id/restore', async (req, res) => {
  const id = toId(req.params.id)
  const result = await tx(async (c) => {
    const entry = (await c.query('SELECT * FROM "TD_deletion_log" WHERE id = $1 FOR UPDATE', [id])).rows[0]
    if (!entry) throw new HttpError(404, 'not found')
    if (entry.restored_at) throw new HttpError(409, 'already restored')
    const restored = await restoreItem(c, entry)
    await c.query('UPDATE "TD_deletion_log" SET restored_by = $2, restored_at = now() WHERE id = $1', [id, req.user.name])
    return restored
  })
  res.json(result)
})
