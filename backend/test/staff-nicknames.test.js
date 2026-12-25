import { test } from 'node:test'
import assert from 'node:assert/strict'
import { nicknameMap, namesForNickname, withNickname } from '../src/lib/staff-nicknames.js'

test('stored staff names map to nicknames', () => {
  const map = nicknameMap([
    { FullNameTH: 'สมชาย ใจดี', NickName: 'Chai' },
    { FullNameTH: '', FullNameEN: 'Jane Doe', NickName: 'Jay' },
    { FullNameTH: 'ชื่อซ้ำ', NickName: 'A' },
    { FullNameTH: 'ชื่อซ้ำ', NickName: 'B' },
    { FullNameTH: 'ไม่มีชื่อเล่น', NickName: ' ' },
  ])
  assert.deepEqual([...map], [['สมชาย ใจดี', 'Chai'], ['Jane Doe', 'Jay']])
  assert.deepEqual(namesForNickname(map, 'cha'), ['สมชาย ใจดี'])
  const row = withNickname(map, { operator: 'สมชาย ใจดี', restored_by: null, deleted_by: 'ผู้ดูแลระบบ' }, 'operator', 'restored_by', 'deleted_by')
  assert.deepEqual(row, { operator: 'Chai', operator_name: 'สมชาย ใจดี', restored_by: null, deleted_by: 'ผู้ดูแลระบบ', deleted_by_name: 'ผู้ดูแลระบบ' })
})
