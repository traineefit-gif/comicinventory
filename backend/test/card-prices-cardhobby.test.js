import assert from 'node:assert/strict'
import { once } from 'node:events'
import test from 'node:test'
import { configureTestLogin } from '../test-support/session.js'

test('Chinese Pokémon lookup validates a CardHobby bid on the item page', async t => {
  Object.assign(process.env, {
    NODE_ENV: 'test', HOST: '127.0.0.1', AUTH_USERS: '', APP_ORIGIN: '', TRUST_LOOPBACK_PROXY: 'false',
    DATABASE_URL: 'postgresql://127.0.0.1/unused_test', GEMINI_API_KEY: 'gemini-test',
    TAVILY_API_KEY: 'tavily-test',
  })
  const login = configureTestLogin()
  const { app } = await import('../src/app.js')
  const server = app.listen(0, '127.0.0.1')
  await once(server, 'listening')
  t.after(() => server.close())
  const cookie = await login(server)

  const http = globalThis.fetch
  const searches = []
  const item = 'https://www.cardhobby.com.cn/market/item/117834352'
  const title = '宝可梦 简中 151C 165/151 顽皮雷弹 S闪 chs'
  t.mock.method(globalThis, 'fetch', async (url, options) => {
    if (String(url) === item) {
      assert.equal(options.redirect, 'error')
      return new Response('<title>' + title + '</title>结束时间</span></td><td>2026-06-18 19:57:31</td>' +
        '当前价</span></td><td><span id="currentPrice">4.15</span></td>')
    }
    assert.equal(String(url), 'https://api.tavily.com/search')
    const body = JSON.parse(options.body)
    searches.push(body.include_domains)
    assert.equal(body.search_depth, 'basic')
    return Response.json({ results: body.include_domains[0] === 'cardhobby.com.cn' ? [
      { url: item, title: '宝可梦 简中 151C 165 ...', content: title },
      { url: 'https://www.cardhobby.com.cn/market/item/2', title: title + ' PSA 10', content: title },
      { url: 'https://www.cardhobby.com.cn/market/item/3', title: title.replace('165/151', '164/151'), content: title.replace('165/151', '164/151') },
    ] : [] })
  })
  const response = await http('http://127.0.0.1:' + server.address().port + '/api/card-prices/search', {
    method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Inventory': '1', cookie },
    body: JSON.stringify({ name: '顽皮雷弹', game: 'Pokémon', number: '165/151', setCode: '151', language: 'zh', rarity: 'S' }),
  })
  assert.equal(response.status, 200)
  assert.deepEqual((await response.json()).offers, [{
    source: 'cardhobby', price: 4.15, currency: 'CNY', url: item, kind: 'auctionBid', notes: '2026-06-18',
  }])
  assert.equal(searches.length, 3)
})
