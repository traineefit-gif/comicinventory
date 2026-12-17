import assert from 'node:assert/strict'
import { test } from 'node:test'

process.env.CARD_PRICE_GEMINI_API_KEY = 'test'

const searchResponse = (rows, groundingChunks) => Response.json({
  candidates: [{
    content: { parts: [{ text: JSON.stringify(rows) }] },
    groundingMetadata: { groundingChunks },
  }],
})

test('barcode price search accepts a new shop and verifies quotes against its listing', async t => {
  process.env.TAVILY_API_KEY = 'test'
  const { searchCardPrices } = await import('../src/lib/card-prices.js')
  const ean = '1234567890123'
  const url = 'https://www.shop.example/booster-box-' + ean
  const australian = 'https://au.example/box-' + ean
  const european = 'https://eu.example/box-' + ean
  const fetch = t.mock.method(globalThis, 'fetch', async (endpoint, request) => {
    const body = JSON.parse(request.body)
    if (endpoint === 'https://api.tavily.com/search') {
      assert.equal(body.include_domains, undefined)
      assert.match(body.query, /1234567890123/)
      return Response.json({ results: [
        { title: 'Sealed booster box', url, content: 'In stock: ฿900.' },
        { title: 'Sealed booster box', url: 'https://other.example/box', content: 'In stock: ฿1,200.' },
        { title: 'Sealed booster box', url: 'https://last.example/box-' + ean, content: 'In stock: ฿1,200.' },
        { title: 'Assorted packs and boxes', url: 'https://www.ebay.com.au/p/12345', content: 'In stock: AU $9.99.' },
        { title: 'Sealed booster box', url: australian, content: 'In stock: $50 AUD.' },
        { title: 'Sealed booster box', url: european, content: 'In stock: 95,90 €.' },
      ] })
    }
    if (endpoint === 'https://api.tavily.com/extract') {
      assert.deepEqual(body.urls, [url, 'https://other.example/box', 'https://last.example/box-' + ean, australian, european])
      const prices = ['฿1,200', '฿1,200', '฿1,200', '$50 AUD', '95,90 €']
      return Response.json({ results: body.urls.map((url, index) => ({ url, raw_content: 'Booster box in stock: ' + prices[index] + '.' })) })
    }
    assert.match(body.contents[0].parts[0].text, /one complete sealed booster box/)
    return searchResponse([
      { id: 0, priceText: '฿1,200' },
      { id: 1, priceText: '฿1,200' },
      { id: 2, priceText: '฿900' },
      { id: 3, priceText: '$50 AUD' },
      { id: 4, priceText: '95,90 €' },
    ])
  })

  const result = await searchCardPrices({ kind: 'box', ean })
  assert.equal(fetch.mock.callCount(), 4)
  assert.deepEqual(result.offers, [
    { source: 'shop.example', url, price: 1200, currency: 'THB', notes: 'Sealed booster box' },
    { source: 'au.example', url: australian, price: 50, currency: 'AUD', notes: 'Sealed booster box' },
    { source: 'eu.example', url: european, price: 95.9, currency: 'EUR', notes: 'Sealed booster box' },
  ])
  await assert.rejects(searchCardPrices({ kind: 'pack', ean: '1234' }), { status: 400 })
})

test('Google price search accepts unfamiliar domains with grounded links', async t => {
  process.env.TAVILY_API_KEY = ''
  const { searchCardPrices } = await import('../src/lib/card-prices.js?google')
  const url = 'https://new.example/pack'
  const redirect = 'https://vertexaisearch.cloud.google.com/grounding-api-redirect/listing'
  t.mock.method(globalThis, 'fetch', async (_endpoint, request) => {
    const body = JSON.parse(request.body)
    assert.deepEqual(body.tools, [{ google_search: {} }])
    assert.match(body.contents[0].parts[0].text, /one sealed booster pack/)
    return searchResponse([
      { url: 'https://new.example/unrelated', price: 1, currency: 'JPY' },
      { url, price: 200, currency: 'JPY' },
      { url: 'https://second.example/pack', price: 10, currency: 'AUD' },
      { url: 'https://ungrounded.example/pack', price: 1, currency: 'THB' },
    ], [{ web: { uri: url } }, { web: { uri: redirect, domain: 'second.example' } }])
  })

  const result = await searchCardPrices({ kind: 'pack', name: 'Sample booster', language: 'Japanese' })
  assert.deepEqual(result.offers.map(({ source, url }) => ({ source, url })), [
    { source: 'new.example', url },
    { source: 'second.example', url: redirect },
  ])
})
