import { test } from 'node:test'
import assert from 'node:assert/strict'
import { parsePriceList } from '../../frontend/src/utils/priceImport.js'
import { isbnTwin } from '../src/lib/isbn.js'

test('isbnTwin turns ISBN-10 into ISBN-13 and back', () => {
  assert.equal(isbnTwin('4088746279'), '9784088746272')
  assert.equal(isbnTwin('9784088746272'), '4088746279')
  assert.equal(isbnTwin('080442957X'), '9780804429573')
  assert.equal(isbnTwin('9780804429573'), '080442957X')
  assert.equal(isbnTwin('9791234567896'), null)
  assert.equal(isbnTwin('abc'), null)
})

test('cells copied from Excel without a header: ISBN, price, cost', () => {
  const { rows, header } = parsePriceList('9784088725093\t120\t80\n978-4-08-872509-3\t130\n\n4088746279\t\t60\n')
  assert.equal(header, false)
  assert.deepEqual(rows[0], { line: 1, isbn: '9784088725093', price: 120, cost: 80 })
  assert.equal(rows[1].error, 'imp.errDuplicate')
  assert.equal(rows[1].first, 1)
  assert.deepEqual(rows[2], { line: 4, isbn: '4088746279', cost: 60 })
})

test('CSV with a header in another order, quotes, baht signs and thousands', () => {
  const csv = '\uFEFFชื่อเรื่อง,ทุน,ISBN,ราคาขาย\r\n"One Piece, 1",80,9784088725093,"฿1,200.00"\r\nX,,9780306406157,135 บาท\r\n'
  const { rows, header } = parsePriceList(csv)
  assert.equal(header, true)
  assert.deepEqual(rows, [
    { line: 2, isbn: '9784088725093', price: 1200, cost: 80 },
    { line: 3, isbn: '9780306406157', price: 135 },
  ])
})

test('semicolons, bad values and an ISBN Excel turned into 9.78409E+12', () => {
  const { rows } = parsePriceList('isbn;price\n9.78409E+12;100\n12345;100\n9784088725093;-5\n9784088725093;1.234\n9780306406157;\n')
  assert.deepEqual(rows.map((r) => r.error), ['imp.errSci', 'imp.errIsbn', 'imp.errPrice', 'imp.errPrice', 'imp.errEmpty'])
})

test('empty input and the row limit', () => {
  assert.deepEqual(parsePriceList('  \n').rows, [])
  const many = Array.from({ length: 10001 }, () => '9784088725093,1').join('\n')
  const r = parsePriceList(many)
  assert.equal(r.tooMany, true)
  assert.equal(r.rows.length, 10000)
})
