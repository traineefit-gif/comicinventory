import { test } from 'node:test'
import assert from 'node:assert/strict'
import express from 'express'

process.env.AI_SHOP_LIMIT = '5'
const { aiLimit, limiter } = await import('../src/middleware/access.js')

// A tiny app: the x-user header stands in for the signed-in staff member.
async function serve(...limits) {
  const app = express()
  app.set('trust proxy', 'loopback')
  app.use((req, _res, next) => { req.user = req.get('x-user') ? { name: req.get('x-user') } : undefined; next() })
  app.post('/a', ...limits[0], (_req, res) => res.json({ ok: true }))
  if (limits[1]) app.post('/b', ...limits[1], (_req, res) => res.json({ ok: true }))
  const server = app.listen(0)
  await new Promise((r) => server.once('listening', r))
  const base = `http://127.0.0.1:${server.address().port}`
  const hit = (path, user) => fetch(base + path, { method: 'POST', headers: user ? { 'x-user': user } : {} }).then((r) => r.status)
  return { hit, close: () => server.close() }
}

test('the per-user count is each staff member’s own', async () => {
  const { hit, close } = await serve([limiter(2, undefined, 'user')])
  try {
    assert.deepEqual([await hit('/a', 'Ann'), await hit('/a', 'Ann'), await hit('/a', 'Ann')], [200, 200, 429])
    assert.equal(await hit('/a', 'Bob'), 200, 'another person is not blocked by Ann')
  } finally { close() }
})

test('the shop-wide AI cap is shared by everyone and every AI route', async () => {
  const { hit, close } = await serve(aiLimit(10, 'test-a'), aiLimit(10, 'test-b'))
  try {
    const statuses = [await hit('/a', 'Ann'), await hit('/a', 'Bob'), await hit('/b', 'Cat'), await hit('/b', 'Ann'), await hit('/a', 'Dan')]
    assert.deepEqual(statuses, [200, 200, 200, 200, 200])
    assert.equal(await hit('/b', 'Eve'), 429, 'the 6th AI call in the minute is refused for anyone, on any route')
  } finally { close() }
})
