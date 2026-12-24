import test from 'node:test'
import assert from 'node:assert/strict'
import { coverPrices, japaneseIsbn, yenOf } from '../src/lib/list-price.js'

const rec = (...prices) => ({ onix: { ProductSupply: { SupplyDetail: { Price: prices } } } })

test('yenOf reads the openBD list price', () => {
  assert.equal(yenOf(rec({ PriceType: '01', CurrencyCode: 'JPY', PriceAmount: '419' })), 419)
  assert.equal(yenOf(rec({ PriceType: '03', CurrencyCode: 'JPY', PriceAmount: '500' }, { PriceType: '01', CurrencyCode: 'JPY', PriceAmount: '460' })), 460)
  assert.equal(yenOf(rec({ PriceType: '01', CurrencyCode: 'USD', PriceAmount: '10' })), null)
  assert.equal(yenOf(rec({ PriceType: '01', PriceAmount: 'abc' })), null)
  assert.equal(yenOf(null), null)
})

test('only Japanese ISBNs are asked for', () => {
  assert.ok(japaneseIsbn('9784088805818'))
  assert.ok(japaneseIsbn('4088746279'))
  assert.ok(!japaneseIsbn('9780306406157'))
  assert.ok(!japaneseIsbn(null))
})

test('coverPrices asks openBD once, keeps order, caches answers', async () => {
  const calls = []
  const fetcher = async (url) => {
    calls.push(url)
    return { ok: true, json: async () => [rec({ PriceType: '01', CurrencyCode: 'JPY', PriceAmount: '400' }), null] }
  }
  const a = await coverPrices(['9784000000001', '9784000000002', '9780306406157'], fetcher)
  assert.equal(calls.length, 1)
  assert.match(calls[0], /isbn=9784000000001,9784000000002$/)
  assert.deepEqual([...a], [['9784000000001', 400], ['9784000000002', null]])
  const b = await coverPrices(['9784000000001', '9784000000002'], fetcher)
  assert.equal(calls.length, 1)
  assert.deepEqual([...b], [...a])
})

test('coverPrices gives nothing (and caches nothing) when openBD fails', async () => {
  let n = 0
  const down = async () => { n++; throw new Error('offline') }
  assert.equal((await coverPrices(['9784000000099'], down)).size, 0)
  assert.equal((await coverPrices(['9784000000099'], down)).size, 0)
  assert.equal(n, 2)
})
