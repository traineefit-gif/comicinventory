export class HttpError extends Error {
  constructor(status, message) {
    super(message)
    this.status = status
  }
}

export function paging(q, defLimit = 10, maxLimit = 100) {
  const page = Math.max(1, parseInt(q.page, 10) || 1)
  const limit = Math.min(maxLimit, Math.max(1, parseInt(q.limit, 10) || defLimit))
  return { page, limit, offset: (page - 1) * limit }
}

export const likeOf = (s) => `%${String(s).replace(/[\\%_]/g, '\\$&')}%`

export const toId = (v) => {
  const n = Number(v)
  if (!Number.isInteger(n) || n < 1) throw new HttpError(400, 'invalid id')
  return n
}

// Postgres errors -> HTTP errors
export function errorHandler(err, _req, res, _next) {
  if (err instanceof HttpError) return res.status(err.status).json({ error: err.message })
  if (err.type === 'entity.parse.failed') return res.status(400).json({ error: 'invalid JSON' })
  const map = { '23505': [409, 'already exists'], '23503': [409, 'in use or reference not found'], '23514': [400, 'value not allowed'], '22P02': [400, 'invalid value'] }
  const hit = map[err.code]
  if (hit) return res.status(hit[0]).json({ error: hit[1], detail: err.detail })
  console.error(err)
  res.status(500).json({ error: 'internal error' })
}
