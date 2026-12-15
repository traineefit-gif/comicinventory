import assert from 'node:assert/strict'
import { once } from 'node:events'
import test from 'node:test'
import { configureTestLogin } from '../test-support/session.js'

test('card price lookup uses Tavily evidence and Gemini without Google grounding', async t => {
  Object.assign(process.env, {
    NODE_ENV: 'test', HOST: '127.0.0.1', AUTH_USERS: '', APP_ORIGIN: '', TRUST_LOOPBACK_PROXY: 'false',
    DATABASE_URL: 'postgresql://127.0.0.1/unused_test', GEMINI_API_KEY: 'gemini-test', CARD_PRICE_GEMINI_API_KEY: '',
    TAVILY_API_KEY: 'tavily-test',
  })
  const login = configureTestLogin()
  const { app } = await import('../src/app.js')
  const server = app.listen(0, '127.0.0.1')
  await once(server, 'listening')
  t.after(() => server.close())
  const cookie = await login(server)

  const http = globalThis.fetch
  const calls = []
  let status = 200
  let empty = false
  let onePiece = false
  let deep = false
  const targeted = []
  t.mock.method(globalThis, 'fetch', async (url, options) => {
    const host = new URL(url).hostname
    calls.push(host)
    if (host === 'yuyu-tei.jp') {
      assert.equal(options.redirect, 'error')
      const { pathname } = new URL(url)
      if (pathname === '/sell/poc/s/s08') {
        return new Response('<a href="https://yuyu-tei.jp/sell/poc/card/s08/10011"><div class="product-img">' +
          '<img alt="011/100 RR アマージョV"></div></a>' +
          '<a href="https://yuyu-tei.jp/sell/poc/card/s08/10101"><div class="product-img">' +
          '<img alt="101/100 SR アマージョV"></div></a>')
      }
      const pokemon = pathname === '/sell/poc/card/s08/10011'
      if (!pokemon) assert.equal(pathname, '/sell/opc/card/prb01/10306')
      return new Response('<script type="application/ld+json">' + JSON.stringify({
        '@type': 'Product', description: pokemon ? '011/100' : 'P-029',
        name: pokemon ? 'RR アマージョV' : 'Bartolomeo',
        offers: { price: '120', priceCurrency: 'JPY' },
      }) + '</script>')
    }
    const body = JSON.parse(options.body)
    if (host === 'api.tavily.com') {
      assert.equal(options.headers.Authorization, 'Bearer tavily-test')
      assert.equal(body.search_depth, 'basic')
      assert.equal(body.auto_parameters, false)
      if (deep) {
        assert.equal(body.include_domains.length, 1)
        const [domain] = body.include_domains
        targeted.push(domain)
        return Response.json({ results: domain === 'cardzcenter.com' ? [
          { url: 'https://cardzcenter.com/card/9', content: 'Electrode 165/151 Chinese price ฿150' },
        ] : [] })
      }
      const local = body.include_domains.includes('cardstreet.app')
      assert.deepEqual(body.include_domains, local
        ? ['tcgcardprice.com', 'cardstreet.app', 'cardzcenter.com']
        : ['yuyu-tei.jp', 'ebay.com'])
      assert.match(body.query, onePiece ? /P-029/ : /165\/151.*Chinese/)
      if (local) assert.match(body.query, /ราคา$/)
      if (status !== 200) return Response.json({}, { status, headers: { 'Retry-After': '12' } })
      if (onePiece) {
        if (!local) assert.match(body.query, /ワンピースカード 販売価格$/)
        return Response.json({ results: local ? [] : [
          { url: 'https://yuyu-tei.jp/sell/opc/card/prb01/10306', content: 'バルトロメオ 120 円' },
        ] })
      }
      const results = local ? [
        { url: 'https://cardstreet.app/card/1', title: 'Electrode 165/151 ' + 'x'.repeat(300), content: 'Electrode 165/151 Chinese price ฿120 ' + 'x'.repeat(1600) },
        { url: 'https://tcgcardprice.com.example.org/card', content: 'Electrode 165/151 Chinese ฿80' },
        { url: 'https://cardzcenter.com/card/4', content: 'Electrode 165/151 Chinese price ฿1200' },
        { url: 'https://tcgcardprice.com/card/5', content: 'Electrode 165/1510 price ฿95' },
      ] : [
        { url: 'https://ebay.com/itm/2', title: 42, content: 'Electrode 165/151 Chinese sold for US $12.50\0' },
      ]
      return Response.json({ results: empty ? [] : results })
    }

    assert.equal(host, 'generativelanguage.googleapis.com')
    assert.equal(options.headers['x-goog-api-key'], 'gemini-test')
    assert.equal(body.tools, undefined)
    assert.equal(body.generationConfig.responseMimeType, 'application/json')
    assert.doesNotMatch(body.contents[0].parts[0].text, /฿80/)
    return Response.json({ candidates: [{ content: { parts: [{ text: JSON.stringify(deep ? [
      { id: 0, priceText: '฿150' },
    ] : onePiece ? [
      { id: 0, priceText: '120 円' },
    ] : [
      { id: 0, priceText: '฿120', url: 'https://elsewhere.example/' },
      { id: 1, priceText: '฿120' },
      { id: 2, priceText: '฿95' },
      { id: 3, priceText: 'US $12.50' },
    ]) }] } }] })
  })

  const send = (name) => http('http://127.0.0.1:' + server.address().port + '/api/card-prices/search', {
    method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Inventory': '1', cookie },
    body: JSON.stringify(onePiece
      ? { name, game: 'One Piece', number: 'P-029', language: 'Japanese', setCode: 'P', rarity: 'P' }
      : { name, number: '165/151', language: 'zh', deep }),
  })
  const result = await (await send('Electrode')).json()
  assert.deepEqual(result.offers, [
    { source: 'cardstreet', price: 120, currency: 'THB', url: 'https://cardstreet.app/card/1', notes: '' },
    { source: 'ebay', price: 12.50, currency: 'USD', url: 'https://ebay.com/itm/2', notes: '' },
  ])
  assert.deepEqual(calls, ['api.tavily.com', 'api.tavily.com', 'generativelanguage.googleapis.com'])
  deep = true
  const expanded = await (await send('Electrode')).json()
  assert.equal(expanded.expanded, true)
  assert.deepEqual(expanded.offers.map(row => row.source), ['cardstreet', 'ebay', 'cardzcenter'])
  assert.deepEqual(targeted.sort(), ['cardzcenter.com', 'tcgcardprice.com', 'yuyu-tei.jp'])
  assert.deepEqual(await (await send('Electrode')).json(), expanded)
  assert.equal(calls.length, 7)
  deep = false
  const afterDeep = calls.length

  empty = true
  assert.deepEqual((await (await send('No matches')).json()).offers, [])
  assert.equal(calls.length, afterDeep + 2)

  onePiece = true
  assert.deepEqual((await (await send('バルトロメオ')).json()).offers, [{
    source: 'yuyutei', price: 120, currency: 'JPY', url: 'https://yuyu-tei.jp/sell/opc/card/prb01/10306', notes: '',
  }])
  assert.deepEqual(calls.slice(afterDeep + 2), ['api.tavily.com', 'api.tavily.com', 'generativelanguage.googleapis.com', 'yuyu-tei.jp'])
  onePiece = false

  status = 432
  const limited = await send('Quota reached')
  assert.equal(limited.status, 429)
  assert.equal(limited.headers.get('retry-after'), '12')
  assert.equal((await send('During cooldown')).status, 429)
  assert.equal(calls.length, afterDeep + 8)
  const pokemon = await http('http://127.0.0.1:' + server.address().port + '/api/card-prices/search', {
    method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Inventory': '1', cookie },
    body: JSON.stringify({ name: 'Tsareena V', game: 'Pokémon', number: '011/100', setCode: 's8', rarity: 'RR', language: 'Japanese', condition: 'Ungraded' }),
  })
  assert.equal(pokemon.status, 200)
  assert.deepEqual((await pokemon.json()).offers, [{
    source: 'yuyutei', price: 120, currency: 'JPY', url: 'https://yuyu-tei.jp/sell/poc/card/s08/10011', notes: 'RR アマージョV',
  }])
  assert.deepEqual(calls.slice(afterDeep + 8), ['yuyu-tei.jp', 'yuyu-tei.jp'])
})
