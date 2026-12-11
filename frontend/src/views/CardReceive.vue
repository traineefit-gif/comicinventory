<script setup>
import { computed, onBeforeUnmount, onMounted, reactive, ref } from 'vue'
import { api } from '@/api'
import { t } from '@/i18n'
import { search } from '@/stores/search.js'
import { useCardSearch } from '@/composables/useCardSearch.js'
import { baht, num } from '@/utils/format.js'
import Cover from '@/components/Cover.vue'
import Icon from '@/components/Icon.vue'
import StatusBadge from '@/components/StatusBadge.vue'

const MAX_QTY = 9999
const INP = 'h-11 w-full rounded-xl border border-line bg-surface px-3 text-sm font-medium focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary/30'
const SMALL = 'h-10 rounded-lg border border-line bg-surface px-2 text-sm font-semibold focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary/30'

const { found, state, reset, focus } = useCardSearch()
const cart = ref([]) // { cardId, title, subtitle, cover_url, qty, cost, price, oldPrice, stock, locationId, shelfCode, isNew, nc }
const card = ref(null) // existing card being filled in
const adding = ref(false) // new card being filled in
const locations = ref([])
const busy = ref(false)
const result = ref(null)
const msg = reactive({ text: '', tone: 'ok' })
const form = reactive({ name: '', subtitle: '', cover_url: '', qty: 1, cost: '', price: '', shelf: '' })
const say = (text = '', tone = 'ok') => { msg.text = text; msg.tone = tone }
const msgClass = computed(() => ({ ok: 'bg-success/15 text-success', warn: 'bg-warning/15 text-warning', err: 'bg-danger-soft text-danger' }[msg.tone]))
const open = computed(() => !!card.value || adding.value)
const active = computed(() => open.value || cart.value.length > 0)
const totals = computed(() => ({
  titles: cart.value.length,
  units: cart.value.reduce((s, i) => s + i.qty, 0),
  cost: cart.value.reduce((s, i) => s + i.qty * i.cost, 0),
  fresh: cart.value.filter((i) => i.isNew).length,
  repriced: cart.value.filter((i) => i.oldPrice != null && i.price !== i.oldPrice).length,
}))

function pick(c) {
  reset(); say(); result.value = null
  const inCart = cart.value.find((i) => i.cardId === c.id)
  if (inCart) { inCart.qty = Math.min(MAX_QTY, inCart.qty + 1); return say(t('cd.inCart'), 'ok') }
  card.value = c; adding.value = false
  Object.assign(form, { qty: 1, cost: '', price: c.price ?? '', shelf: c.location_id ?? '' })
}
function addNew() {
  reset(); say(); result.value = null
  card.value = null; adding.value = true
  Object.assign(form, { name: '', subtitle: '', cover_url: '', qty: 1, cost: '', price: '', shelf: '' })
}
const close = () => { card.value = null; adding.value = false }
const stepQty = (d) => { form.qty = Math.min(MAX_QTY, Math.max(1, (+form.qty || 1) + d)) }
const shelfCode = (id) => locations.value.find((l) => String(l.id) === String(id))?.code ?? ''

function addToCart() {
  const qty = Math.floor(+form.qty), cost = parseFloat(form.cost), price = parseFloat(form.price)
  const title = card.value ? card.value.title : form.name.trim()
  if (!title) return say(t('cd.nameRequired'), 'err')
  if (adding.value && form.cover_url.trim() && !/^https?:\/\/\S+$/i.test(form.cover_url.trim())) return say(t('rc.coverInvalid'), 'err')
  if (!(qty >= 1)) return say(t('rc.qtyRequired'), 'err')
  if (String(form.cost).trim() === '' || !(cost >= 0) || !(price > 0)) return say(t('rc.priceRequired'), 'err')
  const base = { qty, cost, price, locationId: String(form.shelf ?? '') }
  if (card.value) {
    const c = card.value
    cart.value.unshift({ ...base, cardId: c.id, title, subtitle: c.subtitle, cover_url: c.cover_url, oldPrice: c.price ?? null, stock: c.quantity ?? 0, isNew: false, nc: null })
  } else {
    const dup = cart.value.find((i) => i.isNew && i.title.toLowerCase() === title.toLowerCase())
    if (dup) Object.assign(dup, { ...base, qty: Math.min(MAX_QTY, dup.qty + qty) })
    else cart.value.unshift({ ...base, cardId: null, title, subtitle: form.subtitle.trim(), cover_url: form.cover_url.trim() || null, oldPrice: null, stock: 0, isNew: true, nc: { title, subtitle: form.subtitle.trim(), cover_url: form.cover_url.trim() } })
  }
  say(t('cd.cartAdded', { name: title, n: qty }), 'ok')
  close()
}

// ---------- cart ----------
const step = (it, d) => { it.qty = Math.min(MAX_QTY, Math.max(1, it.qty + d)) }
function onCartInput(it, field, e) {
  const v = parseFloat(e.target.value)
  if (field === 'qty' && v >= 1) it.qty = Math.min(MAX_QTY, Math.floor(v))
  else if (field === 'cost' && v >= 0) it.cost = v
  else if (field === 'price' && v > 0) it.price = v
}
const onCartChange = (it, field, e) => { e.target.value = it[field] }

async function confirm() {
  if (!cart.value.length || busy.value) return
  busy.value = true
  say()
  try {
    const r = await api.receiveCard({ items: cart.value.map((i) => ({ card_id: i.cardId, new_card: i.nc, quantity: i.qty, cost_price: i.cost, sell_price: i.price, location_id: i.locationId || null })) })
    cart.value = []
    result.value = r
  } catch { say(t('form.saveError'), 'err') } finally { busy.value = false }
}

let ctrl = null
onMounted(() => {
  ctrl = new AbortController()
  api.listLocations({ limit: 100, sort: 'code' }, ctrl.signal).then((r) => { locations.value = (r.items ?? []).filter((l) => l.status !== 'inactive') }).catch(() => {})
})
onBeforeUnmount(() => ctrl?.abort())
</script>

<template>
  <div>
    <h1 class="flex items-center gap-2 text-2xl font-bold"><Icon name="scan" :size="28" />{{ t('nav.receive') }}</h1>
    <p class="mt-1 text-sm text-ink/70">{{ t('cd.pickHint') }}</p>
  </div>
  <p v-if="msg.text" role="status" aria-live="polite" class="rounded-xl px-4 py-3 text-sm font-medium" :class="msgClass">{{ msg.text }}</p>

  <div v-if="result" class="card space-y-2 border-2 border-success/40 p-5" role="status">
    <p class="flex items-start gap-2 font-semibold text-success"><Icon name="check" :size="20" class="mt-0.5 shrink-0" :sw="2.5" /><span>{{ t('cd.batchDone', { no: result.receipt_no, titles: result.titles, units: result.units, cost: baht(result.total_cost) }) }}</span></p>
    <p class="text-sm text-ink/70">{{ t('rc.doneDetail', { n: result.new_cards ?? 0, p: result.price_changes ?? 0 }) }}</p>
  </div>

  <!-- start (idle) / compact bar (working) -->
  <div v-if="active" class="card flex flex-wrap items-center gap-3 px-5 py-3">
    <span class="text-primary"><Icon name="cards" :size="24" /></span>
    <p class="min-w-0 flex-1 text-sm font-semibold">{{ t('cd.pickHint') }}</p>
    <button type="button" class="btn !min-h-10 !px-4 !text-[13px]" @click="focus()"><Icon name="search" :size="16" />{{ t('rc.searchBtn') }}</button>
    <button type="button" class="btn !min-h-10 !px-4 !text-[13px]" @click="addNew"><Icon name="plus" :size="16" :sw="2.5" />{{ t('cd.newCard') }}</button>
  </div>
  <section v-else class="card flex flex-wrap items-center justify-center gap-3 px-6 py-10">
    <button type="button" class="btn btn-primary !min-h-12 gap-2 px-8" @click="focus()"><Icon name="search" :size="20" />{{ t('rc.searchBtn') }}</button>
    <span class="text-sm text-ink/60">{{ t('cd.orWord') }}</span>
    <button type="button" class="btn !min-h-12 gap-2 px-8" @click="addNew"><Icon name="plus" :size="18" :sw="2.5" />{{ t('cd.newCard') }}</button>
  </section>

  <section v-if="search && state !== 'idle'" class="card p-4">
    <div v-if="state === 'loading'" role="status" :aria-label="t('state.loading')" class="space-y-2"><div class="skeleton h-12"></div><div class="skeleton h-12"></div></div>
    <template v-else>
      <h2 class="mb-3 text-base font-bold">{{ t('rc.searchResults') }}</h2>
      <ul v-if="found.length" class="divide-y divide-line">
        <li v-for="c in found" :key="c.id" class="flex items-center gap-3 py-2">
          <Cover :src="c.cover_url" :title="c.title" kind="cards" class="h-14 w-10 shrink-0 rounded-lg" />
          <div class="min-w-0 flex-1"><p class="truncate font-semibold">{{ c.title }}</p><p class="truncate text-xs text-ink/60">{{ c.subtitle }} · {{ t('book.remaining') }} {{ num(c.quantity) }} {{ t('unit.cards') }}</p></div>
          <StatusBadge :status="c.status" />
          <button type="button" class="btn btn-primary !min-h-9 !px-3 !text-[13px]" @click="pick(c)">{{ t('rc.pick') }}</button>
        </li>
      </ul>
      <p v-else class="py-4 text-center text-sm text-ink/70">{{ t('rc.noResults') }}</p>
      <div class="mt-3 flex justify-center"><button type="button" class="btn gap-2" @click="addNew"><Icon name="plus" :size="16" :sw="2.5" />{{ t('cd.newCard') }}</button></div>
    </template>
  </section>

  <div v-if="active" class="grid items-start gap-6 lg:grid-cols-3">
    <div class="space-y-4 lg:col-span-2">
      <form v-if="open" class="card space-y-4 border-2 border-primary/40 p-5" novalidate @submit.prevent="addToCart">
        <div v-if="card" class="flex gap-4">
          <Cover :src="card.cover_url" :title="card.title" kind="cards" class="h-28 w-20 shrink-0 rounded-lg" />
          <div class="min-w-0 flex-1 space-y-1.5">
            <span class="inline-flex rounded-full bg-success px-2.5 py-1 text-xs font-semibold text-white">{{ t('rc.foundBadge') }}</span>
            <h2 class="text-lg font-bold">{{ card.title }}</h2>
            <p class="text-xs text-ink/60">{{ card.subtitle }}</p>
            <p class="flex flex-wrap items-center gap-x-4 gap-y-1 text-sm text-ink/80">
              <StatusBadge :status="card.status" /><span>{{ t('book.remaining') }} {{ num(card.quantity) }} {{ t('unit.cards') }}</span>
              <span v-if="card.price != null">{{ t('cd.curPrice') }} <b>{{ baht(card.price) }}</b></span><span>{{ t('rc.curShelf') }} <b>{{ card.location_code || t('rc.none') }}</b></span>
            </p>
          </div>
        </div>
        <template v-else>
          <h2 class="flex items-center gap-2 text-lg font-bold"><Icon name="plus" :size="20" :sw="2.5" class="text-primary" />{{ t('cd.newCard') }}</h2>
          <div class="grid gap-3 sm:grid-cols-2">
            <label class="block text-sm font-medium">{{ t('cd.name') }} <span class="text-danger">*</span><input v-model="form.name" maxlength="150" data-autofocus :class="[INP, 'mt-1.5']"></label>
            <label class="block text-sm font-medium">{{ t('cd.subtitle') }}<input v-model="form.subtitle" maxlength="150" :class="[INP, 'mt-1.5']"></label>
          </div>
          <label class="block text-sm font-medium">{{ t('rc.fCover') }}
            <input v-model="form.cover_url" type="url" inputmode="url" placeholder="https://..." maxlength="500" :class="[INP, 'mt-1.5']">
            <span class="mt-1 block text-xs font-normal text-ink/60">{{ t('rc.fCoverHint') }}</span>
          </label>
        </template>

        <div class="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
          <div class="block text-sm font-medium">{{ t('rc.fQty') }}
            <div class="mt-1.5 flex items-center gap-1">
              <button type="button" class="btn !min-h-11 w-11 !px-0" :aria-label="t('rc.dec')" @click="stepQty(-1)"><Icon name="minus" :size="16" :sw="2.5" /></button>
              <input v-model="form.qty" type="number" min="1" :max="MAX_QTY" :aria-label="t('rc.fQty')" :class="[INP, '!px-1 text-center font-bold']">
              <button type="button" class="btn !min-h-11 w-11 !px-0" :aria-label="t('rc.inc')" @click="stepQty(1)"><Icon name="plus" :size="16" :sw="2.5" /></button>
            </div>
          </div>
          <label class="block text-sm font-medium">{{ t('rc.fCost') }}<input v-model="form.cost" type="number" min="0" step="0.01" inputmode="decimal" placeholder="0.00" :class="[INP, 'mt-1.5']"></label>
          <label class="block text-sm font-medium">{{ t('rc.fPrice') }}<input v-model="form.price" type="number" min="0" step="0.01" inputmode="decimal" placeholder="0.00" :class="[INP, 'mt-1.5']"></label>
          <label class="block text-sm font-medium">{{ t('rc.fShelf') }}
            <select v-model="form.shelf" :class="[INP, 'mt-1.5']"><option value="">{{ card ? t('rc.curShelf') + ': ' + (card.location_code || t('rc.none')) : t('rc.shelfLater') }}</option><option v-for="l in locations" :key="l.id" :value="l.id">{{ l.code }} · {{ l.zone }}</option></select>
          </label>
        </div>
        <div class="flex justify-end gap-2">
          <button type="button" class="btn" @click="close">{{ t('action.cancel') }}</button>
          <button type="submit" class="btn btn-primary"><Icon name="plus" :size="16" :sw="2.5" />{{ t('rc.addCart') }}</button>
        </div>
      </form>

      <ul v-if="cart.length" class="space-y-3">
        <li v-for="(it, i) in cart" :key="it.cardId ?? 'n' + it.title" class="card flex flex-wrap items-center gap-3 p-3">
          <Cover :src="it.cover_url" :title="it.title" kind="cards" class="h-16 w-12 shrink-0 rounded-lg" />
          <div class="min-w-0 flex-1 basis-44">
            <h3 class="truncate font-semibold" :title="it.title">{{ it.title }}</h3>
            <p class="truncate text-xs text-ink/60">{{ it.subtitle }}</p>
            <p class="mt-1 flex flex-wrap items-center gap-2 text-xs text-ink/80">
              <span v-if="it.isNew" class="rounded-full bg-primary px-2 py-0.5 font-semibold text-white">{{ t('rc.newBadge') }}</span>
              <span v-else>{{ t('book.remaining') }} {{ num(it.stock) }} → <b class="text-success">{{ num(it.stock + it.qty) }}</b></span>
              <span v-if="it.oldPrice != null">{{ t('rc.oldPrice') }} {{ baht(it.oldPrice) }}</span>
            </p>
          </div>
          <div class="flex flex-wrap items-end gap-2">
            <label class="block text-[11px] font-medium text-ink/60">{{ t('rc.fQty') }}
              <span class="mt-0.5 flex items-center gap-1">
                <button type="button" class="btn !min-h-10 w-9 !px-0" :aria-label="t('rc.dec')" :disabled="it.qty <= 1" @click="step(it, -1)"><Icon name="minus" :size="14" :sw="2.5" /></button>
                <input type="number" min="1" :max="MAX_QTY" :value="it.qty" :class="[SMALL, 'w-16 text-center']" @input="onCartInput(it, 'qty', $event)" @change="onCartChange(it, 'qty', $event)">
                <button type="button" class="btn !min-h-10 w-9 !px-0" :aria-label="t('rc.inc')" @click="step(it, 1)"><Icon name="plus" :size="14" :sw="2.5" /></button>
              </span>
            </label>
            <label class="block text-[11px] font-medium text-ink/60">{{ t('rc.fCostShort') }}<input type="number" min="0" step="0.01" :value="it.cost" :class="[SMALL, 'mt-0.5 block w-24']" @input="onCartInput(it, 'cost', $event)" @change="onCartChange(it, 'cost', $event)"></label>
            <label class="block text-[11px] font-medium text-ink/60">{{ t('rc.fPriceShort') }}<input type="number" min="0" step="0.01" :value="it.price" :class="[SMALL, 'mt-0.5 block w-24']" @input="onCartInput(it, 'price', $event)" @change="onCartChange(it, 'price', $event)"></label>
            <label class="block text-[11px] font-medium text-ink/60">{{ t('rc.fShelf') }}
              <select v-model="it.locationId" :class="[SMALL, 'mt-0.5 block w-36']"><option value="">{{ it.isNew ? t('rc.shelfLater') : t('rc.curShelf') }}</option><option v-for="l in locations" :key="l.id" :value="String(l.id)">{{ l.code }} · {{ l.zone }}</option></select>
            </label>
            <button type="button" class="btn !min-h-10 w-10 !px-0 text-danger" :aria-label="t('rc.remove')" @click="cart.splice(i, 1)"><Icon name="trash" :size="16" /></button>
          </div>
        </li>
      </ul>
    </div>

    <aside class="card space-y-4 p-5 lg:sticky lg:top-4">
      <h2 class="flex items-center gap-2 text-base font-bold"><Icon name="box" />{{ t('rc.cartTitle') }}</h2>
      <dl class="space-y-2 text-sm">
        <div class="flex justify-between gap-3"><dt class="text-ink/70">{{ t('rc.titles') }}</dt><dd class="font-semibold">{{ num(totals.titles) }}</dd></div>
        <div class="flex justify-between gap-3"><dt class="text-ink/70">{{ t('rc.units') }}</dt><dd class="text-lg font-semibold text-success">+{{ num(totals.units) }} {{ t('unit.cards') }}</dd></div>
        <div class="flex justify-between gap-3"><dt class="text-ink/70">{{ t('rc.totalCost') }}</dt><dd class="text-lg font-semibold">{{ baht(totals.cost) }}</dd></div>
        <div v-if="totals.fresh" class="flex justify-between gap-3"><dt class="text-ink/70">{{ t('cd.newCards') }}</dt><dd class="font-semibold">{{ num(totals.fresh) }}</dd></div>
        <div v-if="totals.repriced" class="flex justify-between gap-3"><dt class="text-ink/70">{{ t('rc.priceChanges') }}</dt><dd class="font-semibold">{{ num(totals.repriced) }}</dd></div>
      </dl>
      <div class="flex flex-col gap-2 pt-1">
        <button type="button" class="btn btn-primary !min-h-12" :disabled="!cart.length || busy" @click="confirm"><Icon name="check" :size="18" :sw="2.5" />{{ busy ? t('rc.saving') : t('rc.confirm') }}</button>
        <button type="button" class="btn" :disabled="!cart.length || busy" @click="cart = []; say()">{{ t('rc.clear') }}</button>
      </div>
    </aside>
  </div>
</template>
