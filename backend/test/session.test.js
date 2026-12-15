import test from 'node:test'
import assert from 'node:assert/strict'
import { createHash, randomBytes } from 'node:crypto'
import { once } from 'node:events'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import express from 'express'
import { DatabaseSync } from 'node:sqlite'

test('protected routes require a session and logout invalidates a persisted cookie', async t => {
  const dir = await mkdtemp(join(tmpdir(), 'inventory-session-'))
  t.after(() => rm(dir, { recursive: true, force: true }))
  Object.assign(process.env, {
    NODE_ENV: 'test', HOST: '127.0.0.1', GOOGLE_CLIENT_ID: '', APP_ORIGIN: '', AUTH_USERS: '',
    SESSION_MAX_HOURS: '720', SESSION_IDLE_HOURS: '168', SESSION_DB_PATH: join(dir, 'sessions.sqlite'),
  })
  const { installAccess } = await import('../src/middleware/access.js')
  const key = randomBytes(32).toString('base64url')
  let server, closeAccess
  async function start() {
    const app = express()
    app.use(express.json())
    closeAccess = await installAccess(app)
    app.use('/api', (req, res) => res.json(req.user))
    server = app.listen(0, '127.0.0.1')
    await once(server, 'listening')
  }
  async function stop() {
    await new Promise((resolve, reject) => server.close(error => error ? reject(error) : resolve()))
    closeAccess()
    server = undefined
  }
  function request(path, method = 'GET', cookie = '', body) {
    return fetch(`http://127.0.0.1:${server.address().port}/api${path}`, {
      method, headers: { 'X-Inventory': '1', 'Content-Type': 'application/json', cookie }, body: JSON.stringify(body),
    })
  }
  try {
    await start()
    assert.equal((await request('/books')).status, 401)
    assert.equal((await request('/session')).status, 204)
    assert.deepEqual(await (await request('/session/config')).json(), { googleClientId: null, keyLoginEnabled: false })
    await stop()

    process.env.AUTH_USERS = JSON.stringify([{ name: 'Test Staff', role: 'staff', hash: createHash('sha256').update(key).digest('hex') }])
    await start()
    const response = await request('/session', 'POST', '', { key })
    assert.equal(response.status, 200)
    const header = response.headers.get('set-cookie')
    assert.match(header, /Max-Age=604800/)
    assert.match(header, /HttpOnly/)
    const cookie = header.split(';')[0]
    await stop()

    await start()
    const renewed = await request('/session', 'GET', cookie)
    assert.deepEqual(await renewed.json(), { name: 'Test Staff', role: 'staff' })
    assert.ok(renewed.headers.get('set-cookie').startsWith(cookie + ';'))
    for (const route of ['/books', '/cards', '/locations', '/stock-movements']) {
      assert.equal((await request(route)).status, 401)
      assert.equal((await request(route, 'GET', cookie)).status, 200)
    }
    const logout = await request('/session', 'DELETE', cookie)
    assert.equal(logout.status, 204)
    assert.match(logout.headers.get('set-cookie'), /^inventory=;/)
    assert.equal((await request('/session', 'GET', cookie)).status, 204)
    assert.equal((await request('/books', 'GET', cookie)).status, 401)
  } finally {
    if (server) await stop()
  }
})

test('legacy sessions survive upgrade and restarts but activity cannot extend the absolute lifetime', async t => {
  const { openSessionStore } = await import('../src/lib/session-store.js')
  const { SESSION_MAX_MS, SESSION_IDLE_MS } = await import('../src/config.js')
  const dir = await mkdtemp(join(tmpdir(), 'inventory-legacy-'))
  const path = join(dir, 'sessions.sqlite')
  t.after(() => rm(dir, { recursive: true, force: true }))
  const token = randomBytes(32).toString('base64url')
  const old = new DatabaseSync(path)
  old.exec('CREATE TABLE sessions (token_hash TEXT PRIMARY KEY, account_id TEXT NOT NULL) STRICT')
  old.prepare('INSERT INTO sessions VALUES (?, ?)').run(createHash('sha256').update(token).digest('hex'), 'account')
  old.close()
  const accounts = new Map([['account', { role: 'staff' }]])
  const start = Date.now()
  let now = start
  t.mock.method(Date, 'now', () => now)
  let store = openSessionStore(accounts, path)
  try {
    assert.equal(store.user(token).role, 'staff')
    store.close()
    store = openSessionStore(accounts, path)
    for (now += SESSION_IDLE_MS / 2; now < start + SESSION_MAX_MS; now += SESSION_IDLE_MS / 2) {
      assert.equal(store.user(token).role, 'staff')
    }
    now = start + SESSION_MAX_MS
    assert.equal(store.user(token), null)
    store.replace(token, null, 'account')
    now += SESSION_IDLE_MS
    assert.equal(store.user(token), null)
  } finally {
    store.close()
  }
})
