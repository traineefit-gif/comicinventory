import test from 'node:test'
import assert from 'node:assert/strict'
import { useReceiptCart } from '../src/composables/useReceiptCart.js'
import { preference, setPreference } from '../src/utils/preferences.js'

test('book and card receipts share editing and totals but have different price ceilings', () => {
  for (const kind of ['books', 'cards']) {
    const { cart, totals, cartError, step, onCartInput, onCartChange } = useReceiptCart(kind)
    cart.value.push({ qty: 1, price: 20, oldPrice: 10, cost: 5.25 }, {
      qty: 2, price: 12, cost: 3, ...(kind === 'books' ? { newBook: {} } : { isNew: true }),
    })
    const item = cart.value[0]
    step(item, 1)
    assert.deepEqual(totals.value, { titles: 2, units: 4, cost: 16.5, fresh: 1, repriced: 1 })
    assert.equal(cartError(), '')
    const event = { target: { value: '10000' } }
    onCartInput(item, 'qty', event)
    onCartChange(item, 'qty', event)
    assert.equal(event.target.value, 9999)
    item.price = 100000000
    assert.equal(cartError(), kind === 'books' ? '' : 'rc.priceRequired')
    item.price = 3.456
    assert.equal(cartError(), 'rc.priceRequired')
    cart.value = Array(201).fill(item)
    assert.equal(cartError(), 'rc.tooManyItems')
  }
})

test('preferences still work for this page when browser storage is denied', t => {
  const original = Object.getOwnPropertyDescriptor(globalThis, 'localStorage')
  Object.defineProperty(globalThis, 'localStorage', { configurable: true, get() { throw new Error('blocked') } })
  t.after(() => {
    if (original) Object.defineProperty(globalThis, 'localStorage', original)
    else delete globalThis.localStorage
  })
  assert.equal(preference('theme'), null)
  setPreference('theme', 'dark')
  assert.equal(preference('theme'), 'dark')
  setPreference('theme', null)
  assert.equal(preference('theme'), null)
})
