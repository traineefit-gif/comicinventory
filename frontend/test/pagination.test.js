import test from 'node:test'
import assert from 'node:assert/strict'
import { collectPages } from '../src/utils/pagination.js'

test('multi-page lists preserve filters and order, update duplicates and respect cancellation', async () => {
  const calls = []
  const fetchPage = async params => {
    calls.push(params)
    return { total: 4, items: [{ id: params.page }, { id: 3, page: params.page }] }
  }
  const rows = await collectPages(fetchPage, { days: 30, limit: 2 })
  assert.deepEqual(rows, [{ id: 1 }, { id: 3, page: 2 }, { id: 2 }])
  assert.deepEqual(calls, [{ days: 30, limit: 2, page: 1 }, { days: 30, limit: 2, page: 2 }])
  const ctrl = new AbortController()
  await assert.rejects(collectPages(async params => {
    ctrl.abort()
    return fetchPage(params)
  }, { limit: 2 }, ctrl.signal), { name: 'AbortError' })
  assert.equal(calls.length, 3)
})
