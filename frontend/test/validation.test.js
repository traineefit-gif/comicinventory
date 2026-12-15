import test from 'node:test'
import assert from 'node:assert/strict'
import { validCover, validPrice } from '../src/utils/validation.js'
import { coverUri, shelfUri } from '../src/utils/art.js'

test('form values work with Vue string and number bindings', () => {
  for (const v of [0, 20.5, '20.50', '99999999.99']) assert.equal(validPrice(v), true)
  for (const v of ['', null, true, '0x10', '1e2', '12.0.0', -1, 1.001, Infinity, '100000000']) assert.equal(validPrice(v), false)
  assert.equal(validCover('https://example.org/cover.png'), true)
  for (const url of ['javascript:void(0)', 'https://', 'https://user@example.org/cover.png']) assert.equal(validCover(url), false)
})

test('generated SVG escapes title, volume and shelf text', () => {
  const value = '<b>&'
  const cover = decodeURIComponent(coverUri({ title: value, volume: value }))
  assert.ok(cover.includes('&lt;B&gt;&amp;'))
  assert.ok(cover.includes('&lt;b&gt;&amp;'))
  assert.ok(decodeURIComponent(shelfUri(value)).includes('&lt;b&gt;&amp;'))
})
