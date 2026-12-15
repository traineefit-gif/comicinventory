import { computed, ref } from 'vue'
import { validPrice } from '../utils/validation.js'

export const MAX_QTY = 9999
const maxCost = 9999999999.99

export function useReceiptCart(kind) {
  const cart = ref([])
  const maxPrice = kind === 'books' ? maxCost : 99999999.99
  const totals = computed(() => ({
    titles: cart.value.length,
    units: cart.value.reduce((s, i) => s + i.qty, 0),
    cost: cart.value.reduce((s, i) => s + i.qty * i.cost, 0),
    fresh: cart.value.filter(i => i.newBook || i.isNew).length,
    repriced: cart.value.filter(i => i.oldPrice != null && i.price !== i.oldPrice).length,
  }))

  function validPrices({ cost, price }) {
    return validPrice(cost, maxCost) && validPrice(price, maxPrice) && Number(price) > 0
  }
  function cartError() {
    if (cart.value.length > 200) return 'rc.tooManyItems'
    if (!cart.value.every(validPrices)) return 'rc.priceRequired'
    return ''
  }
  function step(item, delta) {
    item.qty = Math.min(MAX_QTY, Math.max(1, item.qty + delta))
  }
  function onCartInput(item, field, event) {
    const value = Number.parseFloat(event.target.value)
    if (field === 'qty' && value >= 1) item.qty = Math.min(MAX_QTY, Math.floor(value))
    else if (field === 'cost' && value >= 0) item.cost = value
    else if (field === 'price' && value > 0) item.price = value
  }
  function onCartChange(item, field, event) {
    event.target.value = item[field]
  }
  return { cart, totals, validPrices, cartError, step, onCartInput, onCartChange }
}
