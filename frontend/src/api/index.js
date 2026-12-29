import { clearSession, sessionChannel, user } from '@/stores/session.js'
import { collectPages } from '@/utils/pagination.js'
import { API_BASE } from '@/config.js'

async function request(path, options = {}) {
  const currentUser = user.value
  const res = await fetch(API_BASE + path, {
    ...options,
    headers: { Accept: 'application/json', 'X-Inventory': '1', ...(options.body && { 'Content-Type': 'application/json' }) },
  })
  if (res.status === 401 && user.value === currentUser) clearSession()
  if (!res.ok) {
    const err = new Error('HTTP ' + res.status)
    err.status = res.status
    if (res.status === 429) err.retryAfter = Number(res.headers.get('Retry-After')) || 60
    const body = await res.json().catch(() => null)
    err.reason = typeof body?.error === 'string' ? body.error : undefined
    if (res.status === 503 && path === '/cards/receive' && err.reason === 'card collection migration required') err.code = 'cardCollectionMigration'
    throw err
  }
  return res.status === 204 ? null : res.json()
}

export const api = {
  cardExchangeRates: (signal) => request('/card-prices/exchange-rates', { signal }),
  searchCardPrices: (card, signal, options = {}) => request('/card-prices/search', { method: 'POST', body: JSON.stringify({ ...card, ...options }), signal }),
  identifyCardPhoto: (data, signal) => request('/card-prices/identify-photo', { method: 'POST', body: JSON.stringify({ data }), signal }),
  identifyEan: (ean, kind, signal) => request('/card-prices/identify-ean', { method: 'POST', body: JSON.stringify({ ean, kind }), signal }),
  generateCardDetails: (card, signal) => request('/card-prices/draft', { method: 'POST', body: JSON.stringify(card), signal }),
  shelveBooks: (body) => request('/books/shelve', { method: 'POST', body: JSON.stringify(body) }),
  session: () => request('/session'),
  sessionConfig: () => request('/session/config'),
  login: (key) => request('/session', { method: 'POST', body: JSON.stringify({ key }) }),
  loginWithGoogle: (credential) => request('/session/google', { method: 'POST', body: JSON.stringify({ credential }) }),
  async logout() {
    await request('/session', { method: 'DELETE' })
    clearSession()
    sessionChannel?.postMessage('logout')
  },
  summary: (signal) => request('/dashboard/summary', { signal }),
  allLocations: signal => collectPages(api.listLocations, { limit: 100, sort: 'code' }, signal),
  async activeLocations(signal) {
    return (await api.allLocations(signal)).filter(l => l.status !== 'inactive')
  },
  locationsSummary: (signal, zone) => request('/locations/summary' + (zone && zone !== 'all' ? '?zone=' + encodeURIComponent(zone) : ''), { signal }),
  listLocations({ search = '', sort = 'code', page = 1, limit = 12, status = 'all', zone = 'all' }, signal) {
    const q = new URLSearchParams({ sort, page, limit })
    if (search) q.set('search', search)
    if (status !== 'all') q.set('status', status)
    if (zone !== 'all') q.set('zone', zone)
    return request('/locations?' + q, { signal })
  },
  createLocation: (body) => request('/locations', { method: 'POST', body: JSON.stringify(body) }),
  removeLocation: (id) => request('/locations/' + encodeURIComponent(id), { method: 'DELETE' }),
  movementsSummary: (params, signal) => request('/stock-movements/summary?' + new URLSearchParams(params), { signal }),
  shopeeSummary: (params, signal) => request('/shopee/summary?' + new URLSearchParams(params), { signal }),
  shopeeOrders: (params, signal) => request('/shopee/orders?' + new URLSearchParams(params), { signal }),
  shopeeReport: (params, signal) => request('/shopee/report?' + new URLSearchParams(params), { signal }),
  salesReport: (params, signal) => request('/sales/report?' + new URLSearchParams(params), { signal }),
  salesRecords: (params, signal) => request('/sales/records?' + new URLSearchParams(params), { signal }),
  salesCompare: (params, signal) => request('/sales/shopee-compare?' + new URLSearchParams(params), { signal }),
  shopeeCutInfo: (sn, signal) => request('/shopee/stock-cut/' + encodeURIComponent(sn), { signal }),
  shopeeCutOrder: (sn, lines) => request('/shopee/stock-cut/' + encodeURIComponent(sn), { method: 'POST', body: JSON.stringify({ lines }) }),
  shopeeReturnOrder: (sn, reason) => request('/shopee/stock-cut/' + encodeURIComponent(sn) + '/return', { method: 'POST', body: JSON.stringify(reason ? { reason } : {}) }),
  bookPricing: (params, signal) => request('/books/pricing?' + new URLSearchParams(params), { signal }),
  saveBookPrices: (items) => request('/books/prices', { method: 'POST', body: JSON.stringify({ items }) }),
  matchPrices: (isbns) => request('/books/prices/match', { method: 'POST', body: JSON.stringify({ isbns }) }),
  priceFormula: () => request('/books/price-formula'),
  savePriceFormula: (body) => request('/books/price-formula', { method: 'PUT', body: JSON.stringify(body) }),
  saveUsedRate: (usedRate) => request('/books/price-formula/used-rate', { method: 'PUT', body: JSON.stringify({ used_rate: usedRate }) }),
  coverPrices: (ids, signal) => request('/books/cover-prices?ids=' + ids.join(','), { signal }),
  deletions: (params, signal) => request('/deletions?' + new URLSearchParams(params), { signal }),
  restoreDeletion: (id) => request('/deletions/' + encodeURIComponent(id) + '/restore', { method: 'POST' }),
  movementsFinance: (params, signal) => request('/stock-movements/finance?' + new URLSearchParams(params), { signal }),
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
  receiveCard: (body) => request('/cards/receive', { method: 'POST', body: JSON.stringify(body) }),
  cardByEan: (code, signal) => request('/cards/ean/' + encodeURIComponent(code), { signal }),
  issueCard: (body) => request('/cards/issue', { method: 'POST', body: JSON.stringify(body) }),
  recentCardIssues: (limit, signal) => request('/cards/issues/recent?limit=' + limit, { signal }),
  updateLocation: (id, body) => request('/locations/' + encodeURIComponent(id), { method: 'PATCH', body: JSON.stringify(body) }),
  shelfBooks: (id, limit, signal) => request(`/locations/${encodeURIComponent(id)}/books?limit=${limit}`, { signal }),
  // key: an ISBN string, or { id } for a book without one
  bookShelves: (key, signal) => request('/books/shelves?' + (typeof key === 'object' ? 'id=' + encodeURIComponent(key.id) : 'isbn=' + encodeURIComponent(key)), { signal }),
  issueBook: (body) => request('/books/issue', { method: 'POST', body: JSON.stringify(body) }),
  recentIssues: (limit, signal) => request('/books/issues/recent?limit=' + limit, { signal }),
  listSeries: (signal) => request('/books/series', { signal }),
  listBookSeries: ({ search, page, limit }, signal) =>
    request('/books/series/catalog?' + new URLSearchParams({ search, page, limit }), { signal }),
  listSeriesBooks: (id, { page, limit }, signal) =>
    request('/books/series/catalog/' + encodeURIComponent(id) + '/books?' + new URLSearchParams({ page, limit }), { signal }),
  receiveBatch: (body) => request('/books/receive', { method: 'POST', body: JSON.stringify(body) }),
  countBook: (id, quantity, { onlyIfUncounted = false } = {}) => request('/books/' + encodeURIComponent(id) + '/count', {
    method: 'POST', body: JSON.stringify({ quantity, ...(onlyIfUncounted && { only_if_uncounted: true }) }),
  }),
  updateCard: (id, body) => request('/cards/' + encodeURIComponent(id), { method: 'PATCH', body: JSON.stringify(body) }),
  updateBook: (id, body) => request('/books/' + encodeURIComponent(id), { method: 'PATCH', body: JSON.stringify(body) }),
  remove: (kind, id) => request(`/${kind}/` + encodeURIComponent(id), { method: 'DELETE' }),
}
