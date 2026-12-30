import assert from 'node:assert/strict'
import test from 'node:test'
import { REVIEW, historyFromSheets, historyRows } from '../src/lib/history-workbook.js'

const HEAD = ['วันที่สั่งซื้อ', 'เลขคำสั่งซื้อ', 'รหัสหนังสือ', 'ISBN', 'จำนวน', 'ยอดขาย (บาท)', 'ข้อสังเกต', 'ผลตรวจ (ผิด = ไม่นำเข้า)']
const MANUAL = ['เลขคำสั่งซื้อ', 'จำนวน', 'ยอดขาย (บาท)', 'คำตอบของคุณ (รหัสหนังสือ / ISBN)']
const book = (ok, manual = []) => [{ sheet: 'จับคู่ได้', data: [HEAD, ...ok] }, { sheet: 'ต้องจับคู่เอง', data: [MANUAL, ...manual] }]
const A = '9784088815169', B = '9784088728407'
const BOOKS = [{ id: '1', isbn: A }, { id: '2', isbn: B }]
const order = (o = {}) => ({ order_sn: '240101AAAAAAAA', direction: 'sale', status: 'to_ship', ordered_at: new Date('2024-01-01T05:00:00Z'), gross: '1000', ...o })
const BEFORE = new Date('2026-12-14T00:00:00+07:00')
const SN = '240101AAAAAAAA'

test('lines marked wrong are left out, remarks without an answer are counted', () => {
  const r = historyFromSheets(book([[null, SN, '1', A, 1, 90, null, null], [null, SN, '2', B, 1, 90, 'ชุด', null], [null, SN, '2', B, 1, 90, 'ชุด', 'ผิด'], [null, SN, '2', B, 1, 90, 'ชุด', 'ถูก']]))
  assert.equal(r.lines.length, 3)
  assert.deepEqual([r.wrong, r.unchecked, r.open], [1, 1, 0])
})

test('an answer may name several books by id or ISBN and shares the price between them', () => {
  const r = historyFromSheets(book([], [[SN, 1, 100, `1, ${B}`], [SN, 1, 50, null]]))
  assert.deepEqual(r.lines.map((l) => [l.book, l.amount]), [[{ id: 1 }, 50], [{ isbn: B }, 50]])
  assert.equal(r.open, 1)
})

test('a typo in the file stops the import', () => {
  assert.throws(() => historyFromSheets(book([[null, SN, 'x', A, 1, 90, null, null]])), /Bad book id/)
  assert.throws(() => historyFromSheets(book([[null, SN, '1', A, 0, 90, null, null]])), /Bad quantity/)
  assert.throws(() => historyFromSheets(book([[null, SN, '1', A, 1, 90, null, 'ไม่แน่ใจ']])), /Mark must be/)
  assert.throws(() => historyFromSheets(book([], [[SN, 1, 50, 'กล่องสุ่ม']])), /Bad answer/)
  assert.throws(() => historyFromSheets([{ sheet: 'จับคู่ได้', data: [HEAD] }]), /not found/)
})

test('copies of one book add up to the exact price', () => {
  const { rows, problems } = historyRows([{ where: 'x', order_sn: SN, book: { id: 1 }, isbn: A, quantity: 3, amount: 100 }], [order()], BOOKS, BEFORE)
  assert.deepEqual(problems, [])
  assert.deepEqual(rows.map((r) => [r.quantity, r.unit_price]), [[1, 33.34], [2, 33.33]])
  assert.equal(rows[0].note, 'Shopee ' + SN)
  assert.equal(rows[0].occurred_at.toISOString(), '2024-01-01T05:00:00.000Z')
})

test('the same book at the same price twice in an order is one row', () => {
  const line = { where: 'x', order_sn: SN, book: { id: 1 }, quantity: 1, amount: 90 }
  assert.deepEqual(historyRows([line, line], [order()], BOOKS, BEFORE).rows.map((r) => r.quantity), [2])
})

test('orders and books that do not fit are reported, not written', () => {
  const line = { where: 'x', order_sn: SN, book: { id: 1 }, isbn: A, quantity: 1, amount: 90 }
  const why = (l, o) => { const r = historyRows([{ ...line, ...l }], o ? [order(o)] : [], BOOKS, BEFORE); return [r.rows.length, r.problems.length] }
  for (const [l, o] of [[{}, null], [{}, { status: 'cancelled' }], [{}, { direction: 'purchase' }], [{}, { ordered_at: null }],
    [{}, { ordered_at: BEFORE }], [{ book: { id: 9 } }, {}], [{ isbn: B }, {}]]) assert.deepEqual(why(l, o), [0, 1])
  assert.equal(historyRows([{ ...line, amount: 1000.01 }], [order()], BOOKS, BEFORE).problems.length, 1)
  assert.deepEqual(why({}, {}), [1, 0])
})

test('each row says whether a person has checked it', () => {
  const of = (...ok) => historyRows(historyFromSheets(book(ok)).lines, [order()], BOOKS, BEFORE).rows.map((r) => r.operator)
  const line = (remark, mark, id = '1', isbn = A) => [null, SN, id, isbn, 1, 90, remark, mark]
  assert.deepEqual(of(line('ชุด', null)), [REVIEW[0]])
  assert.deepEqual(of(line(null, null)), [REVIEW[1]])
  assert.deepEqual(of(line('ชุด', 'ถูก')), [REVIEW[2]])
  assert.deepEqual(of(line(null, 'ถูก'), line('ชุด', null)), [REVIEW[0]]) // merged into one row: the least sure wins
})
