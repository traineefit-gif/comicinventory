import assert from 'node:assert/strict'
import { test } from 'node:test'
import { matchSet, normTitle, pickBooks, titleIndex, volumesOf } from '../src/lib/shopee-match.js'

// made-up series, not the shop's inventory
const index = titleIndex([
  { id: 1, title_jp: 'デモ物語', title_en: 'Demo Story', title_th: 'เรื่องสาธิต' },
  { id: 2, title_jp: null, title_en: 'Demo Story Gaiden', title_th: null },
  { id: 3, title_jp: null, title_en: 'One', title_th: null },
  { id: 4, title_jp: 'デモ物語 映画', title_en: 'Demo Story', title_th: 'เรื่องสาธิต เดอะมูฟวี่', books: 1 },
  { id: 5, title_jp: 'デモ物語 特別編', title_en: 'Demo Story', title_th: 'สาธิต', books: 3 },
])

test('title normalising ignores case, spaces, punctuation and width', () => {
  assert.equal(normTitle('Ｄｅｍｏ  Story!'), 'demostory')
  assert.equal(normTitle('デモ・物語'), 'デモ物語')
})

test('matches a series by any of its titles, longest first', () => {
  assert.equal(matchSet('[มังงะภาษาญี่ปุ่น,สภาพดี] Demo Story / เรื่องสาธิต เล่ม : 1-3', index)?.id, 1)
  assert.equal(matchSet('[มังงะ] デモ物語 เล่ม 2', index)?.id, 1)
  assert.equal(matchSet('[มังงะ] Demo Story Gaiden 1 เล่มจบ', index)?.id, 2)
})

test('a series sharing one title loses to the one matching more titles, then to the bigger one', () => {
  assert.equal(matchSet('[มังงะ] Demo Story/เรื่องสาธิต/デモ物語 เล่ม 3', index)?.id, 1)
  assert.equal(matchSet('[มังงะ] Demo Story เล่ม 3', index)?.id, 5)
})

test('ignores short Latin titles, card listings and unknown items', () => {
  assert.equal(matchSet('[มังงะ] Someone Special', index), null)
  assert.equal(matchSet('[เกมการ์ดโปเกมอน] Demo Story pack', index), null)
  assert.equal(matchSet('ขาแขวน ชั้นวางของเหล็ก', index), null)
})

test('volumes come from the option first, then the name', () => {
  assert.deepEqual(volumesOf('Demo Story เล่ม : 1-2,4-7', 'เล่ม 4'), [4])
  assert.deepEqual(volumesOf('Demo Story เล่ม : 1-2,4-7', null), [1, 2, 4, 5, 6, 7])
  assert.deepEqual(volumesOf('Demo Story', 'Set. 1-3 [ในซีล]'), [1, 2, 3])
  assert.deepEqual(volumesOf('Demo Story Set.1-2 + Prologue', null), [1, 2])
  assert.equal(volumesOf('Demo Story 1 เล่มจบ', null), null)
})

test('picks books by volume and lists volumes not in the inventory', () => {
  const books = [{ id: 10, volume_label: '1' }, { id: 11, volume_label: 'เล่ม 2' }, { id: 12, volume_label: '4' }]
  assert.deepEqual(pickBooks(books, [2, 3]), { books: [books[1]], missing: [3], volumes: [2, 3] })
  assert.deepEqual(pickBooks([books[0]], null).books, [books[0]])
  assert.deepEqual(pickBooks(books, null).books, [])
})
