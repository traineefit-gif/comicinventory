import { ref } from 'vue'
import { useRoute, useRouter } from 'vue-router'

// The issue pages opened from a Shopee order: ?order=<order number>&price=<unit price>[&book=<id>].
// While the order is attached, each item picked gets channel Shopee and the note "Shopee <order>", which is
// how the Shopee orders page knows the order was cut (and can put it back if Shopee cancels it).
export function useShopeeLink() {
  const route = useRoute()
  const router = useRouter()
  const order = String(route.query.order ?? '').replace(/[^0-9A-Z]/g, '').slice(0, 20)
  const price = Number(route.query.price)
  const book = /^\d{1,18}$/.test(String(route.query.book ?? '')) ? String(route.query.book) : null
  const link = ref(order.length >= 10 ? { order, price: route.query.price != null && Number.isFinite(price) && price >= 0 ? String(price) : null } : null)
  if (Object.keys(route.query).length) router.replace({ query: {} }) // a reload should not attach it again
  const note = () => (link.value ? 'Shopee ' + link.value.order : '')
  // form fields for the next item picked
  const preset = () => (link.value ? { channel: 'shopee', note: note(), ...(link.value.price != null && { price: link.value.price }) } : {})
  // detach: also drop the note it put in the form
  function clear(form) {
    if (form && form.note === note()) form.note = ''
    link.value = null
  }
  return { link, book, preset, clear }
}
