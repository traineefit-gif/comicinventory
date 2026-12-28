import { test } from 'node:test'
import assert from 'node:assert/strict'
import { RETURN_REASONS, returnNote, returnReason, splitPrice, suggestLine } from '../src/lib/shopee-cut.js'

const set = { id: 1, title_en: 'Demo' }
const at = '2026-12-18T00:30:00.000Z'
const before = '2026-12-14T01:00:00.000Z'
const after = '2026-12-23T05:00:00.000Z'
const book = (id, vol, stock, changed_at = before) => ({ id, volume_label: String(vol), stock, changed_at })

test('splitPrice keeps 2 decimals and adds up', () => {
  assert.deepEqual(splitPrice(170, 3), [56.67, 56.67, 56.66])
  assert.deepEqual(splitPrice(100, 2), [50, 50])
  assert.deepEqual(splitPrice(10, 0), [])
})

test('option naming one volume is exact and ticked', () => {
  const s = suggestLine({ name: '[มังงะ] Demo เล่ม : 1-3', option: 'เล่ม 2', quantity: 1, price: 90 }, set, [book(1, 1, 2), book(2, 2, 1), book(3, 3, 1)], at)
  assert.equal(s.kind, 'exact')
  assert.equal(s.checked, true)
  assert.deepEqual(s.books.map((b) => [b.book_id, b.copies, b.unit_price, b.ok, b.changed_after]), [[2, 1, 90, true, false]])
})

test('two copies of one volume', () => {
  const s = suggestLine({ name: 'Demo เล่ม : 1-3', option: 'เล่ม 1', quantity: 2, price: 95 }, set, [book(1, 1, 4)], at)
  assert.deepEqual(s.books.map((b) => [b.copies, b.unit_price]), [[2, 95]])
  assert.equal(s.checked, true)
})

test('a range with no option is a set: price split, not ticked', () => {
  const s = suggestLine({ name: 'Demo เล่ม : 3-5', option: null, quantity: 1, price: 300 }, set, [book(3, 3, 1), book(4, 4, 1), book(5, 5, 1)], at)
  assert.equal(s.kind, 'set')
  assert.equal(s.checked, false)
  assert.deepEqual(s.books.map((b) => b.unit_price), [100, 100, 100])
})

test('stock changed after the order, uncounted or short is flagged and not ticked', () => {
  const changed = suggestLine({ name: 'Demo', option: 'เล่ม 1', quantity: 1, price: 90 }, set, [book(1, 1, 3, after)], at)
  assert.equal(changed.books[0].changed_after, true)
  assert.equal(changed.checked, false)
  const uncounted = suggestLine({ name: 'Demo', option: 'เล่ม 1', quantity: 1, price: 90 }, set, [book(1, 1, null, null)], at)
  assert.equal(uncounted.books[0].ok, false)
  assert.equal(uncounted.checked, false)
  const short = suggestLine({ name: 'Demo', option: 'เล่ม 1', quantity: 2, price: 90 }, set, [book(1, 1, 1)], at)
  assert.equal(short.books[0].ok, false)
})

test('cards, unknown series, missing volumes', () => {
  assert.equal(suggestLine({ name: 'Pokémon Card Game [sv4M]', quantity: 1, price: 50 }, set, [], at).kind, 'card')
  assert.equal(suggestLine({ name: 'Unknown', quantity: 1, price: 50 }, null, [], at).kind, 'no_match')
  assert.equal(suggestLine({ name: 'Demo', option: 'เล่ม 9', quantity: 1, price: 50 }, set, [book(1, 1, 1)], at).kind, 'not_in_inventory')
  assert.equal(suggestLine({ name: 'Demo', option: null, quantity: 1, price: 50 }, set, [book(1, 1, 1), book(2, 2, 1)], at).kind, 'volume_unknown')
  const partial = suggestLine({ name: 'Demo', option: 'Set. 1-3', quantity: 1, price: 300 }, set, [book(1, 1, 1), book(2, 2, 1)], at)
  assert.deepEqual([partial.kind, partial.missing, partial.checked], ['partial', [3], false])
})

test('return notes carry the reason and can be read back', () => {
  assert.equal(returnNote('2612272C63D0R4'), 'Shopee 2612272C63D0R4 (ยกเลิก)') // the default stays the cancel note
  assert.equal(returnNote('2612272C63D0R4', 'bounced'), 'Shopee 2612272C63D0R4 (ตีกลับ)')
  assert.equal(returnNote('2612272C63D0R4', 'customer'), 'Shopee 2612272C63D0R4 (ลูกค้าคืน)')
  for (const r of Object.keys(RETURN_REASONS)) assert.equal(returnReason(returnNote('X', r)), r)
  assert.equal(returnReason('Shopee X'), null)
  assert.equal(returnReason('Shopee X (อื่น)'), null)
  assert.equal(returnReason(null), null)
})
