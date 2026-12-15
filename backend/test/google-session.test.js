import test from 'node:test'
import assert from 'node:assert/strict'
import { once } from 'node:events'
import { OAuth2Client } from 'google-auth-library'

test('Google sign-in checks the nonce, rejects replay and refreshes staff privileges', async t => {
  const clientId = 'test.apps.googleusercontent.com'
  Object.assign(process.env, {
    NODE_ENV: 'test', HOST: '127.0.0.1', APP_ORIGIN: '', GOOGLE_CLIENT_ID: clientId,
    DATABASE_URL: 'postgresql://127.0.0.1/unused_test', SESSION_DB_PATH: ':memory:',
  })
  const { pool } = await import('../src/db.js')
  const staff = { Email: 'staff@example.org', FullNameEN: 'Operator', NickName: 'Tester',
    JobTitle: 'Manager', Authority: 'Admin', Status: 'Available' }
  t.mock.method(pool, 'query', async sql => {
    assert.match(sql, /staff_private/)
    return { rows: [staff], fields: Object.keys(staff).map(name => ({ name })) }
  })
  const claims = { sub: 'test', email_verified: true, email: staff.Email, hd: 'example.org' }
  let audience
  t.mock.method(OAuth2Client.prototype, 'verifyIdToken', async options => {
    audience = options.audience
    return { getPayload: () => claims }
  })
  const { app, closeAccess } = await import('../src/app.js')
  const server = app.listen(0, '127.0.0.1')
  await once(server, 'listening')
  t.after(async () => {
    server.close()
    closeAccess()
    await pool.end()
  })
  const base = 'http://127.0.0.1:' + server.address().port + '/api/session'
  const config = await fetch(base + '/config', { headers: { 'X-Inventory': '1' } })
  const cookie = config.headers.get('set-cookie').split(';')[0]
  const challenge = await config.json()
  assert.equal(challenge.googleClientId, clientId)
  const signIn = () => fetch(base + '/google', {
    method: 'POST', headers: { cookie, 'Content-Type': 'application/json', 'X-Inventory': '1' },
    body: JSON.stringify({ credential: 'simulated' }),
  })
  assert.equal((await signIn()).status, 401)
  assert.equal(audience, clientId)
  claims.nonce = challenge.nonce
  claims.email = 'unknown@example.org'
  assert.equal((await signIn()).status, 403)
  claims.email = staff.Email
  const loggedIn = await signIn()
  assert.equal(loggedIn.status, 200)
  assert.deepEqual(await loggedIn.json(), { name: 'Tester', role: 'admin', jobTitle: 'Manager' })
  assert.equal((await signIn()).status, 401)
  const sessionCookie = loggedIn.headers.getSetCookie().find(s => s.startsWith('inventory=')).split(';')[0]
  const session = () => fetch(base, { headers: { cookie: sessionCookie } })
  let now = Date.now()
  t.mock.method(Date, 'now', () => now)
  staff.Authority = 'staff'
  now += 31000
  assert.equal((await (await session()).json()).role, 'staff')
  staff.Status = 'Resigned'
  now += 31000
  assert.equal((await session()).status, 204)
  staff.Status = 'Available'
  now += 31000
  assert.equal((await session()).status, 204)
})
