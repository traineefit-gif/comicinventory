<script setup>
import { useLoader } from '@/composables/useLoader.js'
import ErrorState from '@/components/ErrorState.vue'
import IssueOptions from '@/components/IssueOptions.vue'
import { ISSUE_CHANNELS } from '@/utils/issueChannel.js'
import { validPrice } from '@/utils/validation.js'
import { computed, onMounted, reactive, ref } from 'vue'
import { RouterLink } from 'vue-router'
import { api } from '@/api'
import { t } from '@/i18n'
import { search } from '@/stores/search.js'
import { useItemSearch } from '@/composables/useItemSearch.js'
import { fmtDateTime, num } from '@/utils/format.js'
import Cover from '@/components/Cover.vue'
import Icon from '@/components/Icon.vue'
import StatusBadge from '@/components/StatusBadge.vue'
import ReceiveStart from '@/components/ReceiveStart.vue'
import { prepareCardPhoto } from '@/utils/cardPhoto.js'
import ShopeeOrderBanner from '@/components/ShopeeOrderBanner.vue'
import { useShopeeLink } from '@/composables/useShopeeLink.js'

const NOTE_MAX = 100
const INP = 'h-10 w-full rounded-xl border border-line bg-surface px-3 text-sm font-medium focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary/30'
const money = (n) => Number(n).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })

const { found, state, reset } = useItemSearch('cards')
const card = ref(null)
const busy = ref(false)
const msg = reactive({ text: '', tone: 'ok' })
const form = reactive({ qty: 1, price: '', purpose: 'sale', channel: '', note: '' })
const shopee = useShopeeLink()
const say = (text = '', tone = 'ok') => { msg.text = text; msg.tone = tone }
const msgClass = computed(() => ({ ok: 'bg-success/15 text-success', warn: 'bg-warning/15 text-warning', err: 'bg-danger-soft text-danger' }[msg.tone]))
const maxQty = computed(() => Math.min(9999, card.value?.quantity ?? 0))

function pick(c) {
  reset(); say()
  if (!(c.quantity > 0)) { card.value = null; return say(t('cd.noStock'), 'warn') }
  card.value = c
  Object.assign(form, { qty: 1, price: c.price ?? '', purpose: 'sale', channel: '', note: '', ...shopee.preset() })
}
// start screen: a box / pack by its EAN-13, or a search for single cards
const startScan = computed(() => ({ badge: t('cd.startBox'), title: t('cd.startEanTitle'), icon: 'barcode', placeholder: t('cd.startEanPh'), button: t('cd.startScanBtn'), check: t('rc.check') }))
const photoBusy = ref(false)
const startFind = computed(() => ({ badge: t('cd.startSingle'), title: t('cd.issueSingleTitle'), icon: 'cards', button: t('cd.issueSearchBtn'), placeholder: t('cd.startSearchPh'),
  photo: t('cp.cameraTitle'), photoUpload: t('cd.photoSearch'), photoBusy: photoBusy.value }))
// a photo of the card: read its name / number, then list matching cards in stock
let photoCtrl
async function searchByPhoto(file) {
  if (photoBusy.value) return
  photoBusy.value = true
  say(t('cd.readingDetails'), 'ok')
  photoCtrl?.abort()
  const current = photoCtrl = new AbortController()
  try {
    const { data } = await prepareCardPhoto(file)
    const r = await api.identifyCardPhoto(data, current.signal)
    if (current.signal.aborted) return
    if (!r.available) return say(t('cd.aiUnavailable'), 'warn')
    const term = r.card?.name?.trim() || r.card?.number?.trim()
    if (!term) return say(t('cd.photoNothing'), 'warn')
    card.value = null
    search.value = term
    say(t('cd.photoRead', { term }), 'ok')
  } catch (failure) {
    if (current.signal.aborted) return
    const key = failure.status === 429 ? 'cp.photoLimited' : ['cam.imageSize', 'cp.photoLarge'].includes(failure.message) ? failure.message : 'cd.aiFailed'
    say(t(key), 'err')
  } finally {
    if (photoCtrl === current) photoBusy.value = false
  }
}
let eanCtrl
async function lookupEan(raw) {
  const code = String(raw ?? '').replace(/\D/g, '')
  if (!/^\d{13}$/.test(code)) return say(t('cd.eanInvalid'), 'err')
  say()
  eanCtrl?.abort()
  const current = eanCtrl = new AbortController()
  try {
    const r = await api.cardByEan(code, current.signal)
    if (current.signal.aborted) return
    if (r.found) pick(r.card)
    else say(t('cd.eanNotInStock'), 'warn')
  } catch (error) {
    if (!current.signal.aborted && error.name !== 'AbortError') say(t('state.errorBody'), 'err')
  }
}
const stepQty = (d) => { form.qty = Math.min(maxQty.value, Math.max(1, (+form.qty || 1) + d)) }

async function confirm() {
  if (busy.value || !card.value) return
  const qty = Number(form.qty), price = parseFloat(form.price)
  if (!Number.isInteger(qty) || qty < 1 || qty > 9999) return say(t('rc.qtyRequired'), 'err')
  if (qty > maxQty.value) return say(t('cd.tooMany', { n: maxQty.value }), 'err')
  if (!validPrice(form.price)) return say(t('is.priceReq'), 'err')
  busy.value = true
  say()
  const name = card.value.title
  try {
    await api.issueCard({ card_id: card.value.id, quantity: qty, unit_price: price, purpose: form.purpose, issue_channel: form.channel || null, note: form.note.trim() })
    say(t('cd.issDone', { name, n: qty }), 'ok')
    card.value = null
    loadRecent()
  } catch (e) { say(e.status === 409 ? t('cd.tooMany', { n: maxQty.value }) : t('form.saveError'), 'err') } finally { busy.value = false }
}

const { data: recent, status: recentStatus, load: loadRecent } = useLoader(signal =>
  api.recentCardIssues(5, signal))
onMounted(loadRecent)
</script>

<template>
  <div>
    <h1 class="flex items-center gap-2 text-2xl font-bold"><Icon name="scan" :size="28" />{{ t('nav.issue') }}</h1>
  </div>
  <ShopeeOrderBanner v-if="shopee.link.value" :order="shopee.link.value.order" @clear="shopee.clear(form)" />
  <ReceiveStart :scan="startScan" :find="startFind" @code="lookupEan" @photo="searchByPhoto" />
  <p v-if="msg.text" role="status" aria-live="polite" class="rounded-xl px-4 py-3 text-sm font-medium" :class="msgClass">{{ msg.text }}</p>

  <section v-if="search && state !== 'idle'" class="card p-4">
    <div v-if="state === 'loading'" role="status" :aria-label="t('state.loading')" class="space-y-2"><div class="skeleton h-12"></div><div class="skeleton h-12"></div></div>
    <p v-else-if="state === 'error'" role="alert" class="text-danger">{{ t('state.errorBody') }}</p>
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
      <p v-else class="py-4 text-center text-sm text-ink/70">{{ t('cd.noResults') }}</p>
    </template>
  </section>

  <div v-if="card" class="grid items-start gap-5 lg:grid-cols-2">
    <section class="card space-y-4 p-5" :aria-label="t('is.bookInfo')">
      <h2 class="flex items-center gap-2 font-bold"><Icon name="cards" :size="20" class="text-primary" />{{ t('is.bookInfo') }}</h2>
      <div class="flex gap-4">
        <Cover :src="card.cover_url" :title="card.title" kind="cards" class="aspect-[5/7] w-32 shrink-0 rounded-xl" />
        <div class="min-w-0 flex-1 space-y-2">
          <h3 class="text-xl font-bold">{{ card.title }}</h3>
          <p v-if="card.subtitle" class="text-sm text-ink/70">{{ card.subtitle }}</p>
          <button type="button" class="text-sm font-semibold text-primary hover:underline" @click="card = null">{{ t('cd.change') }}</button>
        </div>
      </div>
      <div class="space-y-2 border-t border-line pt-4">
        <p class="flex flex-wrap items-center gap-2 text-sm"><Icon name="box" :size="18" class="text-primary" />{{ t('is.remaining') }}<StatusBadge :status="card.status" /></p>
        <p class="text-3xl font-bold text-primary">{{ num(card.quantity) }} <span class="text-xl">{{ t('unit.cards') }}</span></p>
        <p class="flex flex-wrap items-center gap-2 text-sm"><Icon name="shelf" :size="18" class="text-primary" />{{ t('is.shelfNow') }}
          <span class="rounded-full bg-secondary px-3 py-1 text-xs font-semibold text-primary">{{ card.location_code || t('rc.none') }}</span>
        </p>
      </div>
    </section>

    <form class="card space-y-4 p-5" novalidate @submit.prevent="confirm">
      <h2 class="flex items-center gap-2 font-bold"><Icon name="box" :size="20" class="text-primary" />{{ t('is.detail') }}</h2>
      <div class="block text-sm font-medium">{{ t('is.qty') }} <span class="text-danger">*</span>
        <div class="mt-1.5 flex items-center gap-2">
          <button type="button" class="btn btn-primary !min-h-11 w-11 !px-0" :aria-label="t('rc.dec')" @click="stepQty(-1)"><Icon name="minus" :size="16" :sw="2.5" /></button>
          <input v-model="form.qty" type="number" min="1" :max="maxQty" :aria-label="t('is.qty')" :class="[INP, '!w-28 text-center font-bold']">
          <button type="button" class="btn btn-primary !min-h-11 w-11 !px-0" :aria-label="t('rc.inc')" @click="stepQty(1)"><Icon name="plus" :size="16" :sw="2.5" /></button>
          <span class="text-sm text-ink/70">{{ t('unit.cards') }}</span>
        </div>
      </div>
      <label class="block text-sm font-medium">{{ t('is.price') }} <span class="text-danger">*</span>
        <span class="mt-1.5 flex items-center gap-2"><input v-model="form.price" type="number" min="0" step="0.01" inputmode="decimal" placeholder="0.00" :class="INP"><span class="text-sm text-ink/70">THB</span></span>
        <span class="mt-1.5 flex items-center gap-1.5 text-xs font-normal text-ink/60"><Icon name="alert" :size="14" />{{ t('is.priceHint') }}</span>
      </label>
      <IssueOptions v-model:purpose="form.purpose" v-model:channel="form.channel" />
      <label class="block text-sm font-medium">{{ t('is.note') }}
        <input v-model="form.note" :maxlength="NOTE_MAX" :placeholder="t('is.notePh')" :class="[INP, 'mt-1.5']">
        <span class="mt-1 block text-right text-xs font-normal text-ink/60">{{ form.note.length }} / {{ NOTE_MAX }}</span>
      </label>
      <div class="flex justify-end"><button type="submit" class="btn btn-primary !min-h-11 gap-2 px-6" :disabled="busy"><Icon name="check" :size="18" :sw="2.5" />{{ busy ? t('is.saving') : t('is.confirm') }}</button></div>
    </form>
  </div>

  <section class="card p-5" :aria-label="t('is.recent')">
    <div class="mb-3 flex items-center justify-between gap-3">
      <h2 class="flex items-center gap-2 font-bold"><Icon name="history" :size="20" class="text-primary" />{{ t('is.recent') }}</h2>
      <RouterLink to="/movements" class="text-sm font-semibold text-primary hover:underline">{{ t('rc.viewAll') }} ›</RouterLink>
    </div>
    <div v-if="recentStatus === 'loading'" class="space-y-2" role="status"><div class="skeleton h-10"></div><div class="skeleton h-10"></div></div>
    <ErrorState v-else-if="recentStatus === 'error'" @retry="loadRecent()" />
    <p v-else-if="!recent.items.length" class="py-4 text-center text-sm text-ink/70">{{ t('is.empty') }}</p>
    <div v-else class="overflow-x-auto">
      <table class="w-full min-w-[34rem] text-left text-sm">
        <thead><tr class="bg-secondary/60 text-xs text-ink/70"><th class="rounded-l-lg px-3 py-2 font-semibold">{{ t('is.when') }}</th><th class="px-3 py-2 font-semibold">{{ t('is.item') }}</th><th class="px-3 py-2 font-semibold">{{ t('is.amount') }}</th><th class="px-3 py-2 font-semibold">{{ t('is.issuedPrice') }}</th><th class="px-3 py-2 font-semibold">{{ t('is.channel') }}</th><th class="rounded-r-lg px-3 py-2 font-semibold">{{ t('is.by') }}</th></tr></thead>
        <tbody>
          <tr v-for="r in recent.items" :key="r.id" class="border-b border-line last:border-0">
            <td class="whitespace-nowrap px-3 py-2.5">{{ fmtDateTime(r.at) }}</td>
            <td class="px-3 py-2.5"><span class="flex items-center gap-2"><Cover :src="r.cover_url" :title="r.title" kind="cards" class="h-9 w-7 shrink-0 rounded" />{{ r.title }}</span></td>
            <td class="whitespace-nowrap px-3 py-2.5">{{ r.quantity }} {{ t('unit.cards') }}</td>
            <td class="whitespace-nowrap px-3 py-2.5">{{ r.unit_price != null ? `${money(r.unit_price)} ${t('is.baht')}` : '–' }}</td>
            <td class="whitespace-nowrap px-3 py-2.5">{{ ISSUE_CHANNELS[r.issue_channel] ?? '–' }}</td>
            <td class="whitespace-nowrap px-3 py-2.5">{{ r.operator || '–' }}</td>
          </tr>
        </tbody>
      </table>
    </div>
  </section>
</template>
