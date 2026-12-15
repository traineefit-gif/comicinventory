import assert from 'node:assert/strict'
import { once } from 'node:events'
import test from 'node:test'
import { configureTestLogin } from '../test-support/session.js'

test('card search validates input and only returns grounded offers from approved markets', async t => {
  Object.assign(process.env, {
    NODE_ENV: 'test', HOST: '127.0.0.1', AUTH_USERS: '', APP_ORIGIN: '', TRUST_LOOPBACK_PROXY: 'false',
    DATABASE_URL: 'postgresql://127.0.0.1/unused_test', GEMINI_API_KEY: 'card-price-test',
    CARD_PRICE_GEMINI_API_KEY: 'card-grounding-test',
    TAVILY_API_KEY: '',
  })
  const login = configureTestLogin()
  const { app } = await import('../src/app.js')
  const server = app.listen(0, '127.0.0.1')
  await once(server, 'listening')
  t.after(() => server.close())
  const cookie = await login(server)
  const http = globalThis.fetch
  let upstream = 200
  let calls = 0
  t.mock.method(globalThis, 'fetch', async (url, options) => {
    const host = new URL(url).hostname
    if (host === 'api.frankfurter.dev') return Response.json([
      { base: 'THB', quote: 'USD', rate: 0.025, date: '2026-01-01' },
      { base: 'THB', quote: 'EUR', rate: 0, date: '2026-01-01' },
    ])
    if (['en.onepiece-cardgame.com', 'www.onepiece-cardgame.com'].includes(host)) {
      const name = host.startsWith('en.') ? 'Gum-Gum Giant' : 'ゴムゴムの巨人'
      return new Response('<a data-src="#OP09-078"><img alt="' + name + '"></a><span>OP09-078</span> | <span>R</span>')
    }
    calls++
    assert.equal(new URL(url).hostname, 'generativelanguage.googleapis.com')
    const { contents, tools } = JSON.parse(options.body)
    assert.equal(options.redirect, 'error')
    assert.equal(options.headers['x-goog-api-key'], tools ? 'card-grounding-test' : 'card-price-test')
    if (upstream === 429 && tools) return Response.json({
      error: { details: [{ '@type': 'type.googleapis.com/google.rpc.RetryInfo', retryDelay: '17.5s' }] },
    }, { status: upstream, headers: { 'Retry-After': '10' } })
    if (contents[0].parts.some(part => part.inlineData)) {
      return Response.json({ candidates: [{ content: { parts: [{
        text: JSON.stringify({ game: 'Pokémon', name: 'Example', number: '066/108', condition: 'guessed condition' }),
      }] } }] })
    }
    if (!tools) {
      assert.match(contents[0].parts[0].text, /OP09-078/)
      return Response.json({ candidates: [{ content: { parts: [{
        text: JSON.stringify({ name: 'Gum-Gum Giant', nameEn: 'Gum-Gum Giant', setCode: 'OP09', price: 100 }),
      }] } }] })
    }
    const content = [
      { source: 'ebay', price: 10, currency: 'USD', url: 'https://www.ebay.com/itm/123' },
      { source: 'cardstreet', price: 50, currency: 'THB', url: 'https://cardstreet.app/card/1' },
      { source: 'tcgcardprice', price: 200, currency: 'THB', url: 'https://tcgcardprice.com.other.net/card' },
    ]
    return Response.json({ candidates: [{
      groundingMetadata: { groundingChunks: [{ web: { domain: 'ebay.com' } }, { web: { domain: 'tcgcardprice.com' } }] },
      content: { parts: [{ text: JSON.stringify(content) }] },
    }] })
  })
  const exchange = await http('http://127.0.0.1:' + server.address().port + '/api/card-prices/exchange-rates', { headers: { cookie } })
  assert.equal(exchange.status, 200)
  assert.deepEqual(await exchange.json(), { rates: [{ currency: 'USD', thb: 40, date: '2026-01-01' }] })
  const send = (body, action = 'search') => http('http://127.0.0.1:' + server.address().port + '/api/card-prices/' + action, {
    method: 'POST', headers: { 'content-type': 'application/json', 'X-Inventory': '1', cookie }, body: JSON.stringify(body),
  })
  assert.equal((await send({ name: '' })).status, 400)
  const results = await Promise.all([send({ name: 'Example' }), send({ name: 'Example' })])
  const data = await results[0].json()
  assert.deepEqual(await results[1].json(), data)
  assert.equal(calls, 1)
  assert.equal(data.available, true)
  assert.deepEqual(data.offers.map(offer => offer.source), ['ebay'])
  assert.equal((await send({ data: 'AAAA' }, 'identify-photo')).status, 400)
  const photo = await (await send({ data: '/9j/2Q==' }, 'identify-photo')).json()
  assert.equal(photo.card.number, '066/108')
  assert.equal(photo.card.condition, '')
  upstream = 429
  const limited = await send({ name: 'Example', language: 'Japanese' })
  assert.equal(limited.status, 429)
  assert.equal(limited.headers.get('retry-after'), '18')
  assert.deepEqual(await limited.json(), { error: 'card provider quota exceeded' })
  assert.equal((await send({ name: 'Different card' })).status, 429)
  const nextPhoto = await send({ data: '/9j/2Q==' }, 'identify-photo')
  assert.equal(nextPhoto.status, 200)
  assert.equal((await nextPhoto.json()).card.number, '066/108')
  assert.deepEqual(await (await send({ name: 'Example' })).json(), data)
  assert.equal((await send({}, 'draft')).status, 400)
  const draft = await (await send({ number: 'OP09-078', game: 'One Piece' }, 'draft')).json()
  assert.equal(draft.names.nameEn, 'Gum-Gum Giant')
  assert.equal(draft.names.nameJp, 'ゴムゴムの巨人')
  assert.equal(draft.card.setCode, 'OP09')
  assert.equal(draft.card.rarity, 'R')
  assert.equal(draft.card.price, undefined)
  assert.equal(calls, 5)
})
