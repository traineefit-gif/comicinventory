import { API_BASE, USE_MOCK } from '@/config.js'
import { mockApi } from '@/api/mock.js'

async function request(path, options = {}) {
  const res = await fetch(API_BASE + path, { headers: { Accept: 'application/json' }, ...options })
  if (!res.ok) {
    const err = new Error('HTTP ' + res.status)
    err.status = res.status
    throw err
  }
  return res.status === 204 ? null : res.json()
}

const realApi = {
  summary: (signal) => request('/dashboard/summary', { signal }),
  setsSummary: (signal) => request('/book-sets/summary', { signal }),
  listSets({ search = '', sort = 'title', page = 1, limit = 10, status = 'all' }, signal) {
    const q = new URLSearchParams({ sort, page, limit })
    if (search) q.set('search', search)
    if (status !== 'all') q.set('status', status)
    return request('/book-sets?' + q, { signal })
  },
  createSet: (body) => request('/book-sets', { method: 'POST', headers: { 'Content-Type': 'application/json', Accept: 'application/json' }, body: JSON.stringify(body) }),
  removeSet: (id) => request('/book-sets/' + encodeURIComponent(id), { method: 'DELETE' }),
  locationsSummary: (signal, zone) => request('/locations/summary' + (zone && zone !== 'all' ? '?zone=' + encodeURIComponent(zone) : ''), { signal }),
  listLocations({ search = '', sort = 'code', page = 1, limit = 12, status = 'all', zone = 'all' }, signal) {
    const q = new URLSearchParams({ sort, page, limit })
    if (search) q.set('search', search)
    if (status !== 'all') q.set('status', status)
    if (zone !== 'all') q.set('zone', zone)
    return request('/locations?' + q, { signal })
  },
  createLocation: (body) => request('/locations', { method: 'POST', headers: { 'Content-Type': 'application/json', Accept: 'application/json' }, body: JSON.stringify(body) }),
  removeLocation: (id) => request('/locations/' + encodeURIComponent(id), { method: 'DELETE' }),
  movementsSummary: (params, signal) => request('/stock-movements/summary?' + new URLSearchParams(params), { signal }),
  listMovements(params, signal) {
    const q = new URLSearchParams()
    for (const [k, v] of Object.entries(params)) if (v !== '' && v != null && v !== 'all') q.set(k, v)
    return request('/stock-movements?' + q, { signal })
  },
  // kind = 'books' | 'cards'
  list(kind, { search = '', sort = 'latest', page = 1, limit = 10, status = 'all' }, signal) {
    const q = new URLSearchParams({ sort, page, limit })
    if (status !== 'all') q.set('status', status)
    if (search) q.set('search', search)
    return request(`/${kind}?` + q, { signal })
  },
  // receiving: ISBN lookup -> { found: true, book } | { found: false, draft } (see API.md)
  // again = search again (AI + web) with an optional hint typed by the user
  lookupIsbn: (isbn, signal, again = null) => request('/books/lookup?isbn=' + encodeURIComponent(isbn) + (again ? '&refresh=1&q=' + encodeURIComponent(again.hint ?? '') : ''), { signal }),
  receiveCard: (body) => request('/cards/receive', { method: 'POST', headers: { 'Content-Type': 'application/json', Accept: 'application/json' }, body: JSON.stringify(body) }),
  issueCard: (body) => request('/cards/issue', { method: 'POST', headers: { 'Content-Type': 'application/json', Accept: 'application/json' }, body: JSON.stringify(body) }),
  recentCardIssues: (limit, signal) => request('/cards/issues/recent?limit=' + limit, { signal }),
  updateLocation: (id, body) => request('/locations/' + encodeURIComponent(id), { method: 'PATCH', headers: { 'Content-Type': 'application/json', Accept: 'application/json' }, body: JSON.stringify(body) }),
  shelfBooks: (id, limit, signal) => request(`/locations/${encodeURIComponent(id)}/books?limit=${limit}`, { signal }),
  bookShelves: (isbn, signal) => request('/books/shelves?isbn=' + encodeURIComponent(isbn), { signal }),
  issueBook: (body) => request('/books/issue', { method: 'POST', headers: { 'Content-Type': 'application/json', Accept: 'application/json' }, body: JSON.stringify(body) }),
  recentIssues: (limit, signal) => request('/books/issues/recent?limit=' + limit, { signal }),
  listSeries: (signal) => request('/books/series', { signal }),
  receiveBatch: (body) => request('/books/receive', { method: 'POST', headers: { 'Content-Type': 'application/json', Accept: 'application/json' }, body: JSON.stringify(body) }),
  remove: (kind, id) => request(`/${kind}/` + encodeURIComponent(id), { method: 'DELETE' }),
}

export const api = USE_MOCK ? mockApi : realApi
