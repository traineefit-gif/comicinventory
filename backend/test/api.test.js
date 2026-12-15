import test from 'node:test'
import assert from 'node:assert/strict'
import { randomBytes, createHash } from 'node:crypto'
import { once } from 'node:events'
import { issueFields, receiptItems, coverUrl } from '../src/lib/validation.js'
import { toId, likeOf } from '../src/lib/http.js'
import { databaseConfig } from '../src/database-config.js'

test('strict IDs, costs, quantities, URLs and literal search', () => {
  for (const v of [true, null, '', [1], -1, 1.5, 2 ** 54]) assert.throws(() => toId(v))
  for (const v of [true, null, '', [], -1, Infinity, '1.234']) {
    assert.throws(() => issueFields({ purpose: 'sale', quantity: 1, unit_price: v }))
    assert.throws(() => receiptItems({ items: [{ quantity: 1, sell_price: 2, cost_price: v }] }, 'card', () => ({})))
  }
  assert.throws(() => coverUrl('javascript:void(0)'))
  assert.equal(likeOf('100%_'), '%100\\%\\_%')
  assert.equal(databaseConfig('postgres://example.org/inventory?sslmode=no-verify').ssl.rejectUnauthorized, true)
})

test('production HTTP security and inventory lifecycle', { skip: !process.env.TEST_DATABASE_URL }, async t => {
  const url = new URL(process.env.TEST_DATABASE_URL)
  assert.equal(url.hostname, '127.0.0.1')
  assert.match(url.pathname, /^\/[a-zA-Z0-9_]+_test$/)
  assert.equal(url.search, '')
  const keys = ['admin', 'staff'].map(role => ({ name: 'Test ' + role, role, key: randomBytes(32).toString('base64url') }))
  const origin = 'https://inventory.example'
  Object.assign(process.env, {
    DATABASE_URL: url.href, NODE_ENV: 'production', APP_ORIGIN: origin, BOOK_API: 'off',
    GOOGLE_CLIENT_ID: '', SESSION_MAX_HOURS: '720', SESSION_IDLE_HOURS: '168', SESSION_DB_PATH: ':memory:',
    GEMINI_API_KEY: '', ANTHROPIC_API_KEY: '', TRUST_LOOPBACK_PROXY: 'false',
    AUTH_USERS: JSON.stringify(keys.map(({ name, role, key }) => ({ name, role, hash: createHash('sha256').update(key).digest('hex') }))),
  })
  const { pool } = await import('../src/db.js')
  t.after(() => pool.end())
  const target = (await pool.query('SELECT current_database() AS db, inet_server_addr() AS host')).rows[0]
  assert.equal(target.db, url.pathname.slice(1))
  assert.equal(target.host, '127.0.0.1')
  const { app, closeAccess } = await import('../src/app.js')
  t.after(closeAccess)
  const server = app.listen(0, '127.0.0.1')
  await once(server, 'listening')
  t.after(() => server.close())
  const base = 'http://127.0.0.1:' + server.address().port + '/api'
  let cookie = ''
  async function request(path, method = 'GET', data, headers = {}) {
    const res = await fetch(base + path, {
      method, headers: { 'Content-Type': 'application/json', 'X-Inventory': '1', cookie, origin, ...headers },
      body: typeof data === 'string' ? data : JSON.stringify(data),
    })
    return { status: res.status, headers: res.headers, body: res.status === 204 ? null : await res.json() }
  }
  async function call(status, ...args) {
    const result = await request(...args)
    assert.equal(result.status, status, args[0] + ' ' + JSON.stringify(result.body))
    return result.body
  }
  const get = path => call(200, path)
  const post = (path, body) => call(201, path, 'POST', body)
  async function login(index) {
    const res = await request('/session', 'POST', { key: keys[index].key })
    assert.equal(res.status, 200)
    const value = res.headers.get('set-cookie')
    for (const attr of ['HttpOnly', 'Secure', 'SameSite=Strict', 'Max-Age=604800']) assert.ok(value.includes(attr))
    cookie = value.split(';')[0]
  }
  const health = await request('/health')
  assert.equal(health.body.ok, true)
  assert.ok(health.headers.get('content-security-policy').includes("script-src 'self'"))
  assert.equal(health.headers.get('x-powered-by'), null)
  assert.equal(health.headers.get('cache-control'), 'no-store')
  await call(204, '/session')
  for (const path of ['/books', '/cards', '/book-sets', '/locations', '/stock-movements', '/dashboard/summary',
    '/cards/1/image', '/books/series/catalog', '/card-prices/exchange-rates']) await call(401, path)
  await call(401, '/session', 'POST', { key: 'invalid' })
  await call(403, '/session', 'POST', {}, { origin: 'https://other.example' })
  await call(403, '/session', 'POST', {}, { 'X-Inventory': '' })
  await login(1)
  assert.equal((await get('/session')).role, 'staff')
  await call(400, '/books/receive', 'POST', '{')
  await call(413, '/books/receive', 'POST', { value: 'a'.repeat(1048576) })
  await call(400, '/cards/receive', 'POST', { items: [null] })
  await call(400, '/books/1/count', 'POST', { quantity: null })
  await call(400, '/books/1/count', 'POST', { quantity: 1, only_if_uncounted: 'true' })
  await call(400, '/books/1', 'PATCH', { publication_year: [] })
  await call(400, '/books/1', 'PATCH', { arbitrary: 'field' })
  await call(400, '/books/1', 'PATCH', { cover_url: 'javascript:void(0)' })
  await call(400, '/stock-movements?from=2026-02-31')
  await call(404, '/unknown')
  const originalQuery = pool.query
  const failure = t.mock.method(pool, 'query', async () => { throw new Error('private diagnostic') })
  const log = t.mock.method(console, 'error', () => {})
  try {
    assert.deepEqual(await call(503, '/health'), { ok: false })
    assert.deepEqual(await call(500, '/books'), { error: 'internal error' })
    assert.equal(log.mock.calls.length, 2)
    for (const entry of log.mock.calls) assert.doesNotMatch(JSON.stringify(entry.arguments), /private diagnostic/)
  } finally {
    failure.mock.restore()
    log.mock.restore()
  }
  assert.equal(pool.query, originalQuery)
  const suffix = randomBytes(4).toString('hex')
  const shelf = { zone: 'มังงะ', floor: 1, shelf_no: 3 }
  const loc = await post('/locations', shelf)
  assert.deepEqual(await call(409, '/locations', 'POST', shelf), { error: 'already exists' })
  assert.equal((await call(200, '/locations/' + loc.id, 'PATCH', { floor: 2, capacity: 60 })).code, 'B-203')
  await get('/locations/summary')
  await get('/locations?sort=latest')
  const isbn = '978' + String(randomBytes(4).readUInt32BE()).padStart(10, '0')
  const item = { isbn, new_book: { title_en: 'Sample ' + suffix }, quantity: 3, cost_price: 12.25, sell_price: 20, location_id: loc.id }
  await call(200, '/locations/' + loc.id, 'PATCH', { status: 'inactive' })
  await call(409, '/books/receive', 'POST', { items: [item] })
  await call(409, '/cards/receive', 'POST', { items: [{ ...item, new_card: { title: 'Inactive test' } }] })
  await call(200, '/locations/' + loc.id, 'PATCH', { status: 'active' })
  const unknown = await get('/books/lookup?isbn=' + isbn)
  assert.equal(unknown.found, false)
  assert.equal(unknown.draft.source, 'manual')
  await call(404, '/books/receive', 'POST', { items: [item, { ...item, book_id: 99999999 }] })
  assert.equal((await get('/books?search=' + isbn)).total, 0)
  assert.equal((await post('/books/receive', { items: [item] })).total_cost, 36.75)
  const book = (await get('/books/lookup?isbn=' + isbn)).book
  const placement = { location_id: loc.id, items: [{ book_id: book.id, quantity: 1 }] }
  await call(409, '/books/shelve', 'POST', placement)
  await post('/books/receive', { items: [{ ...item, book_id: book.id, quantity: 2, location_id: null }] })
  const secondIsbn = isbn.slice(0, -1) + ((Number(isbn.at(-1)) + 1) % 10)
  await post('/books/receive', { items: [{ ...item, isbn: secondIsbn }] })
  const secondBook = (await get('/books/lookup?isbn=' + secondIsbn)).book
  await call(409, '/books/shelve', 'POST', { ...placement, items: [...placement.items, { book_id: secondBook.id, quantity: 1 }] })
  const placed = await post('/books/shelve', { ...placement, items: [{ book_id: book.id, quantity: 2 }] })
  assert.deepEqual([placed.code, placed.units], ['B-203', 2])
  const relocated = await get('/books/shelves?id=' + book.id)
  assert.equal(relocated.book.quantity, 5)
  assert.deepEqual(relocated.shelves.map(row => [row.location_id, row.quantity]), [[loc.id, 5]])
  const moves = await get('/stock-movements?activity=shelve')
  assert.ok(moves.items.some(row => row.note === 'B-203' && row.quantity === 2 && row.operator === keys[1].name))
  await call(200, '/books/' + book.id + '/count', 'POST', { quantity: 3 })
  await get('/books/series')
  const catalog = await get('/books/series/catalog?search=' + suffix)
  const series = catalog.items.find(row => row.volumes === 2)
  assert.ok(series)
  assert.equal((await get('/books/series/catalog/' + series.id + '/books?limit=1')).total, 2)
  await call(409, '/books/' + book.id + '/count', 'POST', { quantity: 0, only_if_uncounted: true })
  await call(403, '/books/' + book.id, 'DELETE')
  assert.equal((await get('/books/shelves?id=' + book.id)).shelves[0].quantity, 3)
  const marker = '<b>text & 100%</b>'
  const edited = await call(200, '/books/' + book.id, 'PATCH', { notes: marker, price: 22, id: 0 })
  assert.equal(edited.notes, marker)
  assert.equal(edited.id, book.id)
  assert.equal((await get('/books?sort=constructor&search=' + encodeURIComponent("O'Reilly_%"))).total, 0)
  const channelNote = 'Channel check ' + suffix
  const issue = { quantity: 2, unit_price: 22, purpose: 'sale', book_id: book.id, isbn, issue_channel: 'shopee', note: channelNote }
  await call(400, '/books/issue', 'POST', { ...issue, issue_channel: 'unknown' })
  const results = await Promise.all([1, 2].map(() => request('/books/issue', 'POST', issue)))
  assert.deepEqual(results.map(r => r.status).sort(), [201, 409])
  const counted = await call(200, '/books/' + book.id + '/count', 'POST', { quantity: 5 })
  assert.deepEqual([counted.before, counted.after], [1, 5])
  const recentBookIssue = (await get('/books/issues/recent')).items[0]
  assert.equal(recentBookIssue.operator, keys[1].name)
  assert.equal(recentBookIssue.issue_channel, 'shopee')
  const photo = Buffer.from([255, 216, 255, 224, 255, 217])
  const card = { quantity: 3, cost_price: 12.25, sell_price: 20, location_id: loc.id, new_card: {
    title: 'Card ' + suffix,
    collection: { category: 'One Piece', name_th: 'ทดสอบ', name_en: 'Test', name_jp: 'カード', set_name: 'OP09',
      card_number: 'OP09-078', rarity: 'R', language: 'Japanese', photo: photo.toString('base64') },
  }, assessment: { low: 18, high: 24, sources: [{ name: 'Yuyu-tei', url: 'https://yuyu-tei.jp/card' }],
    fast: 18, mid: 20, suggest_high: 24, note: 'Test reference' } }
  const received = await post('/cards/receive', { items: [card] })
  const { id: cardId, card_code: code } = (await get('/cards?search=' + suffix)).items[0]
  assert.deepEqual(received.card_codes, [code])
  assert.equal((await get('/cards?search=' + code)).items[0].id, cardId)
  const image = await fetch(base + '/cards/' + cardId + '/image', { headers: { cookie, origin } })
  assert.equal(image.headers.get('content-type'), 'image/jpeg')
  assert.deepEqual(Buffer.from(await image.arrayBuffer()), photo)
  const { rows: [savedCard] } = await pool.query(
    'SELECT name_th, name_en, name_jp, set_name, card_number, rarity, created_at FROM "MD_cards" WHERE id = $1', [cardId])
  assert.equal(savedCard.name_th, 'ทดสอบ')
  assert.equal(savedCard.name_en, 'Test')
  assert.equal(savedCard.name_jp, 'カード')
  assert.equal(savedCard.card_number, 'OP09-078')
  assert.ok(savedCard.created_at instanceof Date)
  const { rows: [savedPrice] } = await pool.query(
    'SELECT a.* FROM "TD_card_price_assessments" a JOIN "TD_stock_receipt_items" i ON a.receipt_item_id=i.id WHERE i.card_id = $1', [cardId])
  assert.equal(savedPrice.sell_price, 20)
  assert.equal(savedPrice.price_low, 18)
  assert.equal(savedPrice.suggest_high, 24)
  assert.equal(savedPrice.price_link[0], 'https://yuyu-tei.jp/card')
  await call(404, '/cards/receive', 'POST', { items: [card, { ...card, card_id: 99999999 }] })
  assert.equal((await get('/cards?search=' + code)).items[0].quantity, 3)
  assert.equal((await pool.query('SELECT count(*)::int AS n FROM "TD_card_price_assessments"')).rows[0].n, 1)
  assert.equal((await post('/cards/issue', { ...issue, card_id: cardId, issue_channel: 'facebook' })).left, 1)
  assert.equal((await get('/cards/issues/recent')).items[0].issue_channel, 'facebook')
  assert.equal((await post('/cards/issue', { card_id: cardId, quantity: 1, unit_price: 0, purpose: 'use', note: channelNote })).left, 0)
  assert.equal((await get('/cards/issues/recent')).items[0].issue_channel, null)
  for (const [channel, label] of [['shopee', 'shopee'], ['facebook', 'facebook'], ['none', null]]) {
    const filtered = await get('/stock-movements?activity=issue&issue_channel=' + channel + '&search=' + encodeURIComponent(channelNote))
    assert.equal(filtered.total, 1)
    assert.equal(filtered.items[0].activity, 'issue')
    assert.equal(filtered.items[0].issue_channel, label)
  }
  await call(400, '/stock-movements?issue_channel=unknown')
  await call(400, '/stock-movements?activity=receive&issue_channel=shopee')
  assert.equal((await get('/locations/' + loc.id + '/books')).titles, 2)
  const literal = await post('/book-sets', { title: 'Prefix_' + suffix })
  const other = await post('/book-sets', { title: 'PrefixX' + suffix })
  assert.equal(other.title_en, 'PrefixX' + suffix)
  const set = await post('/book-sets', { title: 'Sample ' + suffix, quantity: 1 })
  for (const path of ['/dashboard/summary', '/book-sets', '/book-sets/summary', '/stock-movements', '/stock-movements/summary']) await get(path)
  await call(403, '/cards/' + cardId, 'DELETE')
  await call(403, '/locations/' + loc.id, 'DELETE')
  await call(403, '/book-sets/' + set.id, 'DELETE')
  await call(204, '/session', 'DELETE')
  await call(401, '/cards')
  await login(0)
  for (const { id } of [literal, other]) await call(204, '/book-sets/' + id, 'DELETE')
  await call(204, '/books/' + secondBook.id, 'DELETE')
  await call(409, '/locations/' + loc.id, 'DELETE')
  for (const [path, id] of [['book-sets', set.id], ['cards', cardId], ['books', book.id], ['locations', loc.id]]) {
    await call(204, '/' + path + '/' + id, 'DELETE')
  }
  const now = Date.now()
  const clock = t.mock.method(Date, 'now', () => now + 8 * 60 * 60 * 1000 + 1)
  assert.equal((await get('/session')).role, 'admin')
  clock.mock.restore()
  for (let i = 0; i < 7; i++) await call(401, '/session', 'POST', {})
  await call(429, '/session', 'POST', {})
  const expired = t.mock.method(Date, 'now', () => now + 8 * 86400000)
  assert.equal((await request('/session')).status, 204)
  await call(401, '/books')
  expired.mock.restore()
})
