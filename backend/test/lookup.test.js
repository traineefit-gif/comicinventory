import test from 'node:test'
import { configureTestLogin } from '../test-support/session.js'
import assert from 'node:assert/strict'
import { randomBytes } from 'node:crypto'
import { once } from 'node:events'

test('AI draft field allowlist and unverified title handling with a simulated provider', async t => {
  Object.assign(process.env, {
    NODE_ENV: 'test', HOST: '127.0.0.1', AUTH_USERS: '', APP_ORIGIN: '', TRUST_LOOPBACK_PROXY: 'false',
    DATABASE_URL: 'postgresql://127.0.0.1/unused_test', BOOK_API: 'off',
    AI_PROVIDER: 'gemini', GEMINI_API_KEY: randomBytes(16).toString('hex'),
  })
  const { pool } = await import('../src/db.js')
  t.mock.method(pool, 'query', async () => ({ rows: [] }))
  const login = configureTestLogin()
  const { app } = await import('../src/app.js')
  const server = app.listen(0, '127.0.0.1')
  await once(server, 'listening')
  t.after(() => server.close())
  const cookie = await login(server)
  t.after(() => pool.end())
  const http = globalThis.fetch
  t.mock.method(globalThis, 'fetch', async () => {
    const text = JSON.stringify({ title_en: 'Draft', title_th: 'ตัวอย่าง', price: 42, _searched: true, confidence: 'low' })
    return Response.json({ candidates: [{ content: { parts: [{ text }] } }] })
  })
  const url = 'http://127.0.0.1:' + server.address().port + '/api/books/lookup?'
  const plain = await (await http(url + 'isbn=9780000000000', { headers: { cookie } })).json()
  assert.equal(plain.draft.title_en, 'Draft')
  assert.equal(plain.draft.title_th, '')
  assert.equal(plain.draft.price, undefined)
  const deep = await (await http(url + 'q=Draft', { headers: { cookie } })).json()
  assert.equal(deep.draft.title_en, 'Draft')
  assert.equal(deep.draft.price, undefined)
})
