export class HttpError extends Error {
  constructor(status, message, { retryAfter } = {}) {
    super(message)
    this.status = status
    this.retryAfter = retryAfter
  }
}

export function paging(q, defLimit = 10, maxLimit = 100) {
  const page = Math.max(1, parseInt(q.page, 10) || 1)
  const limit = Math.min(maxLimit, Math.max(1, parseInt(q.limit, 10) || defLimit))
  if (!Number.isSafeInteger(page * limit)) throw new HttpError(400, 'invalid page')
  return { page, limit, offset: (page - 1) * limit }
}

export const likeOf = (s) => `%${String(s).replace(/[\\%_]/g, '\\$&')}%`

export const toId = (v) => {
  const n = typeof v === 'string' && /^\d+$/.test(v) ? Number(v) : v
  if (!Number.isSafeInteger(n) || n < 1) throw new HttpError(400, 'invalid id')
  return n
}

// Postgres errors -> HTTP errors
export function errorHandler(err, _req, res, _next) {
  if (res.headersSent) return _next(err)
  if (err instanceof HttpError) {
    if (err.retryAfter) res.set('Retry-After', String(err.retryAfter))
    return res.status(err.status).json({ error: err.message })
  }
  if (err.type === 'entity.parse.failed') return res.status(400).json({ error: 'invalid JSON' })
  if (err.status === 413) return res.status(413).json({ error: 'payload too large' })
  if (err.status === 415) return res.status(415).json({ error: 'unsupported encoding' })
  if (err.status === 400) return res.status(400).json({ error: 'invalid request' })
  if (/^22[A-Z0-9]{3}$/.test(err.code)) return res.status(400).json({ error: 'invalid value' })
  const map = { '23505': [409, 'already exists'], '23503': [409, 'in use or reference not found'], '23514': [400, 'value not allowed'] }
  const hit = Object.hasOwn(map, err.code) && map[err.code]
  if (hit) return res.status(hit[0]).json({ error: hit[1] })
  console.error('Request failed', _req.method, err.code ?? err.name)
  res.status(500).json({ error: 'internal error' })
}
