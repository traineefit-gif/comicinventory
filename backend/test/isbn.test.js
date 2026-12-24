import { test } from 'node:test'
import assert from 'node:assert/strict'
import { isbnChecksumOk } from '../src/lib/isbn.js'
import { isbnChecksumOk as frontendCheck } from '../../frontend/src/utils/bookCode.js'

const good = ['9784088725093', '9780306406157', '4088725093', '080442957X', '2900000000001']
const bad = ['9784088716154', '9784088725094', '4088746272', '0804429570', '978408872509', 'ABCDEFGHIJ']

test('valid ISBN-13 / ISBN-10 / shop EAN-13 pass, typos fail', () => {
  for (const s of good) assert.equal(isbnChecksumOk(s), true, s)
  for (const s of bad) assert.equal(isbnChecksumOk(s), false, s)
})

test('the browser uses the same rule as the server', () => {
  for (const s of [...good, ...bad]) assert.equal(frontendCheck(s), isbnChecksumOk(s), s)
})
