import assert from 'node:assert/strict'
import { test } from 'node:test'
import { compareSales, pairOrders, salesBridge, titleParts } from '../src/lib/sales-match.js'

// made-up titles, not the shop's sales
const order = (order_sn, date, items, extra = {}) => {
  const list = items.map(([name, option, price, quantity = 1]) => ({ name, option, price, quantity }))
  const gross = list.reduce((s, i) => s + i.price * i.quantity, 0)
  return { order_sn, date, status: 'to_ship', cancelled: false, items: list, subtotal: gross, gross, ...extra }
}
const entry = (key, date, titles, amount, units = titles.length, kind = 'sale') => ({ key, date, titles, amount, units, kind, rows: [1] })

test('titles lose the shop prefix and give their volumes', () => {
  const p = titleParts('[มังงะภาษาญี่ปุ่น,สภาพดี] Demo Story/เรื่องสาธิต เล่ม : 2-4,7')
  assert.deepEqual([...p.numbers].sort(), [2, 3, 4, 7])
  assert.ok(p.words.has('demo') && !p.words.has('มังงะภาษาญี่ปุ่น'))
})

test('same title sold twice the same day pairs by volume', () => {
  const m = pairOrders(
    [entry('a', '2025-01-02', ['Demo Story เล่ม 3'], 75), entry('b', '2025-01-02', ['Demo Story เล่ม 5'], 75)],
    [order('ORDER00005', '2025-01-02', [['Demo Story', 'เล่ม 5', 85]]), order('ORDER00003', '2025-01-02', [['Demo Story', 'เล่ม 3', 85]])])
  assert.equal(m.get('a').order_sn, 'ORDER00003')
  assert.equal(m.get('b').order_sn, 'ORDER00005')
})

test('an order cancelled and placed again: the one that went through is used', () => {
  const m = pairOrders([entry('a', '2025-01-02', ['Demo Story เล่ม 3'], 75)], [
    order('ORDER0000A', '2025-01-02', [['Demo Story', 'เล่ม 3', 85]], { cancelled: true, status: 'cancelled' }),
    order('ORDER0000B', '2025-01-02', [['Demo Story', 'เล่ม 3', 85]])])
  assert.equal(m.get('a').order_sn, 'ORDER0000B')
})

test('one order written as two lines is shared, other days and titles are not paired', () => {
  const m = pairOrders(
    [entry('a', '2025-01-02', ['Demo Story เล่ม 3'], 75), entry('b', '2025-01-02', ['Demo Story เล่ม 5'], 75), entry('c', '2025-02-20', ['Demo Story เล่ม 3'], 75), entry('d', '2025-01-02', ['Unrelated Title'], 900)],
    [order('ORDER00001', '2025-01-02', [['Demo Story', 'เล่ม 3', 85], ['Demo Story', 'เล่ม 5', 85]])])
  assert.equal(m.get('a').order_sn, 'ORDER00001')
  assert.equal(m.get('b').order_sn, 'ORDER00001')
  assert.deepEqual([m.get('a').how, m.get('b').how].sort(), ['match', 'shared'])
  assert.equal(m.has('c') || m.has('d'), false)
})

test('a title in another language pairs by day and amount only when nothing else fits', () => {
  const thai = (sn) => order(sn, '2025-01-02', [['เรื่องสาธิต', null, 100]])
  assert.equal(pairOrders([entry('a', '2025-01-02', ['Demo Story'], 92)], [thai('ORDER00001')]).get('a')?.how, 'amount')
  assert.equal(pairOrders([entry('a', '2025-01-02', ['Demo Story'], 92)], [thai('ORDER00001'), thai('ORDER00002')]).size, 0)
})

test('the bridge from the emails to the sheet adds up and each sale is in one bucket', () => {
  const c = compareSales([
    entry('old', '2024-12-01', ['Before Emails'], 50),
    entry('a', '2025-01-02', ['Demo Story เล่ม 3'], 75),
    entry('b', '2025-01-05', ['Only In Sheet'], 60),
    entry('c', '2025-01-06', ['Returned Book'], 80, 1, 'excluded'),
    entry('d', '2025-01-07', ['Price Unknown'], null, 1, 'no_price'),
    entry('e', '2025-01-08', ['Cancelled Later'], 70),
  ], [
    order('ORDER00001', '2025-01-02', [['Demo Story', 'เล่ม 3', 85]]),
    order('ORDER00002', '2025-01-03', [['เฉพาะในเมล', null, 300]]),
    order('ORDER00003', '2025-01-06', [['Returned Book', null, 90]]),
    order('ORDER00004', '2025-01-07', [['Price Unknown', null, 110]]),
    order('ORDER00005', '2025-01-08', [['Cancelled Later', null, 80]], { cancelled: true, status: 'cancelled' }),
    order('ORDER00006', '2025-01-20', [['After The Sheet', null, 40]]),
  ])
  const b = salesBridge(c)
  assert.deepEqual([b.mail.baht, b.matched.gross, b.matched.baht, b.fees], [625, 85, 75, 10])
  assert.deepEqual([b.mail_only.n, b.newer.n, b.sheet_excluded.n, b.no_price.n, b.sheet_only.n, b.before_mail.n, b.mail_cancelled.n], [1, 1, 1, 1, 1, 1, 1])
  assert.equal(b.mail.baht, b.matched.gross + b.mail_only.baht + b.newer.baht + b.sheet_excluded.baht + b.no_price.baht)
  assert.equal(b.sheet.baht, b.mail.baht - b.mail_only.baht - b.newer.baht - b.sheet_excluded.baht - b.no_price.baht - b.fees + b.sheet_only.baht + b.before_mail.baht + b.mail_cancelled.baht)
  assert.equal(b.sheet.baht, 255)
})
