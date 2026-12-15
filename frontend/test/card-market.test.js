import test from 'node:test'
import assert from 'node:assert/strict'
import { cardKey, importMarketBackup, marketLinks, marketSummary, mergeMarketHistory, recognizedGame, safeOffer, thaiMarketAverage, thbRange } from '../src/utils/cardMarket.js'

test('photo game labels map to known games and leave an unknown game blank', () => {
  assert.equal(recognizedGame('ONE PIECE Card Game'), 'One Piece')
  assert.equal(recognizedGame('ワンピースカードゲーム'), 'One Piece')
  assert.equal(recognizedGame('Pokémon TCG'), 'Pokémon')
  assert.equal(recognizedGame('Unidentified'), '')
})

test('market summary converts established rates and weights the recommendation toward Thai sources', () => {
  const offers = [
    { source: 'cardzcenter', price: 69, currency: 'THB' },
    { source: 'yuyutei', price: 100, currency: 'JPY' },
    { source: 'ebay', price: 2, currency: 'USD' },
  ]
  const summary = marketSummary(offers, [{ currency: 'JPY', thb: 0.21 }])
  assert.equal(summary.count, 2)
  assert.equal(summary.average, 45)
  assert.equal(summary.median, 45)
  assert.equal(summary.low, 21)
  assert.equal(summary.high, 69)
  assert.equal(summary.recommended, 61.8)
  assert.equal(marketSummary(offers.slice(1), []), null)
  const bid = safeOffer({ source: 'cardhobby', price: 4.15, currency: 'CNY', kind: 'auctionBid' })
  assert.equal(bid.kind, 'auctionBid')
  assert.equal(marketSummary([bid], [{ currency: 'CNY', thb: 4.5 }]), null)
})

test('legacy card history keeps sourced prices and rejects unsafe links', () => {
  const imported = importMarketBackup({ history: [{
    query: { name: 'Example card', game: 'Pokémon', number: '066/108' },
    savedAt: '2026-12-14T08:00:00Z',
    result: { sources: {
      tcgcardprice: { status: 'found', price: 400, currency: 'THB', source_url: 'https://tcgcardprice.com/card/1' },
      ebay: { status: 'found', price: 15, currency: 'USD', source_url: 'https://ebay.com.example.net/card/1' },
      yuyutei: { status: 'not_found', price: 500, currency: 'JPY' },
    } },
  }] })
  assert.equal(imported.length, 1)
  assert.deepEqual(imported[0].offers.map(({ source, url }) => [source, url]), [
    ['tcgcardprice', 'https://tcgcardprice.com/card/1'], ['ebay', ''],
  ])
  assert.equal(imported[0].imported, true)
  assert.deepEqual(thbRange(imported[0].offers), { low: 400, high: 400, median: 400 })
  assert.match(marketLinks(imported[0].card).yuyutei, /yuyu-tei\.jp\/sell\/poc\//)
  assert.equal(safeOffer({ source: 'unknown', price: 200, currency: 'THB' }), null)
})

test('merging history preserves distinct prints and the existing entry when importing', () => {
  const card = { name: 'Example', game: 'Pokémon', number: '001' }
  const current = { card, offers: [], pinned: true }
  const older = { card: { ...card, name: ' example ' }, offers: [{ source: 'ebay' }], pinned: false }
  const other = { card: { ...card, number: '002' }, offers: [] }
  assert.equal(cardKey(card), cardKey(older.card))
  assert.deepEqual(mergeMarketHistory([older, other], [current]), [current, other])
})

test('Thai market average only uses Thai-market quotes already in THB', () => {
  assert.deepEqual(thaiMarketAverage([
    { source: 'tcgcardprice', price: 101, currency: 'THB' },
    { source: 'cardstreet', price: 104, currency: 'THB' },
    { source: 'yuyutei', price: 200, currency: 'JPY' },
    { source: 'ebay', price: 900, currency: 'THB' },
  ]), { price: 102.5, count: 2 })
})
