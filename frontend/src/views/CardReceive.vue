<script setup>
import { MAX_QTY, useReceiptCart } from '@/composables/useReceiptCart.js'
import { validPrice, validCover } from '@/utils/validation.js'
import { computed, nextTick, onBeforeUnmount, onMounted, reactive, ref } from 'vue'
import { api } from '@/api'
import { useRoute } from 'vue-router'
import { t } from '@/i18n'
import { search } from '@/stores/search.js'
import { useItemSearch } from '@/composables/useItemSearch.js'
import { baht, num } from '@/utils/format.js'
import Cover from '@/components/Cover.vue'
import CardPricePanel from '@/components/CardPricePanel.vue'
import CameraScanner from '@/components/CameraScanner.vue'
import Icon from '@/components/Icon.vue'
import Modal from '@/components/Modal.vue'
import StatusBadge from '@/components/StatusBadge.vue'
import { prepareCardPhoto } from '@/utils/cardPhoto.js'
import { recognizedGame } from '@/utils/cardMarket.js'

const INP = 'h-11 w-full rounded-xl border border-line bg-surface px-3 text-sm font-medium focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary/30'
const SMALL = 'h-10 rounded-lg border border-line bg-surface px-2 text-sm font-semibold focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary/30'

const { found, state, reset } = useItemSearch('cards')
const { cart, totals, validPrices, cartError, step, onCartInput, onCartChange } = useReceiptCart('cards')
const card = ref(null) // existing card being filled in
const adding = ref(true)
const locations = ref([])
const busy = ref(false)
const result = ref(null)
const msg = reactive({ text: '', tone: 'ok' })
const emptyCollection = () => ({ name_th: '', name_en: '', name_jp: '', category: '', set_name: '', card_number: '', rarity: '', language: '', photo: null })
const form = reactive({ name: '', subtitle: '', cover_url: '', qty: 1, cost: 0, price: '', shelf: '', collection: emptyCollection(), assessment: null, card_set_id: '' })
const receiveForm = ref(null)
const photoInput = ref(null)
const cameraOpen = ref(false)
const priceCard = ref(null)
const priceSearchButton = ref(null)
const analysing = ref('')
let analysisController
const say = (text = '', tone = 'ok') => { msg.text = text; msg.tone = tone }
const msgClass = computed(() => ({ ok: 'bg-success/15 text-success', warn: 'bg-warning/15 text-warning', err: 'bg-danger-soft text-danger' }[msg.tone]))

function pick(c) {
  cancelAnalysis()
  reset(); say(); result.value = null
  const inCart = cart.value.find((i) => i.cardId === c.id)
  if (inCart) { inCart.qty = Math.min(MAX_QTY, inCart.qty + 1); return say(t('cd.inCart'), 'ok') }
  card.value = c; adding.value = false
  Object.assign(form, { qty: 1, cost: '', price: c.price ?? '', shelf: c.location_id ?? '', collection: emptyCollection(), assessment: null, card_set_id: '' })
}
function addNew() {
  cancelAnalysis()
  reset(); say(); result.value = null
  resetDraft()
}

function resetDraft() {
  card.value = null; adding.value = true
  Object.assign(form, { name: '', subtitle: '', cover_url: '', qty: 1, cost: 0, price: '', shelf: '', collection: emptyCollection(), assessment: null, card_set_id: presetSet })
  onCardSet()
}
const titleKey = value => value.trim().toLowerCase()
const collectionIdentity = entry => [entry.category, entry.set_name, entry.card_number, entry.rarity, entry.language].map(titleKey).join('|')
function cardQuery() {
  const collection = form.collection
  const category = card.value?.categories?.[0] ?? collection.category
  return {
    name: card.value?.title ?? form.name,
    game: recognizedGame(category) || (category.trim() ? 'Other' : ''),
    number: collection.card_number, setCode: collection.set_name, rarity: collection.rarity, language: collection.language,
  }
}

function fillCardDraft({ card: details, names }, fromPhoto) {
  if (!details) return false
  const name = (details.name ?? '').slice(0, 150)
  const collection = form.collection
  const read = {
    category: recognizedGame(details.game ?? '') || details.game,
    set_name: details.setCode, card_number: details.number, rarity: details.rarity, language: details.language,
    name_th: names?.nameTh || (/[\p{Script=Thai}]/u.test(name) ? name : ''),
    name_en: names?.nameEn || (/^[-\d\sA-Za-z'.:]+$/.test(name) ? name : ''),
    name_jp: names?.nameJp || (/[\p{Script=Hiragana}\p{Script=Katakana}]/u.test(name) ? name : ''),
  }
  const changedCard = fromPhoto && (
    (name && form.name.trim() && titleKey(name) !== titleKey(form.name)) ||
    (details.number && collection.card_number.trim() && titleKey(details.number) !== titleKey(collection.card_number))
  )
  if (changedCard) {
    Object.assign(collection, emptyCollection(), { photo: collection.photo })
    Object.assign(form, { subtitle: '', cover_url: '', price: '', assessment: null })
  }
  let filled = false
  if (name && (fromPhoto || !form.name.trim())) { form.name = name; filled = true }
  for (const [field, value] of Object.entries(read)) {
    if (!value || (!fromPhoto && collection[field].trim())) continue
    collection[field] = value
    filled = true
  }
  if (!form.subtitle.trim()) {
    form.subtitle = [collection.card_number, collection.set_name, collection.rarity, collection.language].filter(Boolean).join(' · ').slice(0, 150)
  }
  return filled
}

function cancelAnalysis() {
  analysisController?.abort()
  cameraOpen.value = false
  analysing.value = ''
}
async function analyseCard(file) {
  cameraOpen.value = false
  if (!adding.value || analysing.value || busy.value) return
  analysing.value = file ? 'photo' : 'details'
  const current = analysisController = new AbortController()
  say()
  try {
    let response
    if (file) {
      const { data, stored } = await prepareCardPhoto(file)
      if (current.signal.aborted) return
      form.collection.photo = stored
      response = await api.identifyCardPhoto(data, current.signal)
    } else {
      const { name_th, name_en, name_jp } = form.collection
      response = await api.generateCardDetails({ ...cardQuery(), nameTh: name_th, nameEn: name_en, nameJp: name_jp }, current.signal)
    }
    if (current.signal.aborted) return
    if (!response.available) return say(t('cd.aiUnavailable'), 'warn')
    const filled = fillCardDraft(response, Boolean(file))
    say(t(filled ? 'cd.aiFilled' : 'cd.aiNothingFilled'), filled ? 'ok' : 'warn')
  } catch (failure) {
    if (current.signal.aborted) return
    const key = failure.status === 429 ? 'cp.photoLimited' :
      ['cam.imageSize', 'cp.photoLarge'].includes(failure.message) ? failure.message : 'cd.aiFailed'
    say(t(key), 'err')
  } finally {
    if (analysisController === current) analysing.value = ''
  }
}

function selectPhoto(event) {
  const file = event.target.files?.[0]
  event.target.value = ''
  if (file) analyseCard(file)
}

function showPriceSearch() {
  const query = cardQuery()
  if (!query.name.trim() || analysing.value || busy.value) return
  priceCard.value = query
}

async function closePriceSearch() {
  priceCard.value = null
  await nextTick()
  priceSearchButton.value?.focus()
}

async function adoptPrice({ price, assessment }) {
  priceCard.value = null
  form.assessment = assessment ?? null
  if (price != null && validPrice(price)) form.price = price
  say(t(price != null ? 'cd.recommendedApplied' : 'cd.assessmentApplied'))
  await nextTick()
  receiveForm.value?.querySelector('[data-sale-price]')?.focus()
  receiveForm.value?.scrollIntoView({ block: 'center' })
}
const close = () => { cancelAnalysis(); resetDraft() }
const stepQty = (d) => { form.qty = Math.min(MAX_QTY, Math.max(1, (+form.qty || 1) + d)) }

// /cards/receive?set=ID (from the card sets page) preselects that set for new cards
const presetSet = /^\d+$/.test(String(useRoute().query.set ?? '')) ? String(useRoute().query.set) : ''
// card sets for the new-card form; picking one fills the game and set code when they are empty
const cardSets = ref([])
const setLabel = (s) => (s ? [s.game, s.code, s.name].filter(Boolean).join(' · ') : '')
function onCardSet() {
  const s = cardSets.value.find((x) => String(x.id) === String(form.card_set_id))
  if (!s) return
  if (!form.collection.category) form.collection.category = s.game
  if (!form.collection.set_name) form.collection.set_name = s.code
}

function addToCart() {
  if (analysing.value || busy.value) return
  const qty = Number(form.qty), cost = parseFloat(form.cost), price = parseFloat(form.price)
  const title = card.value ? card.value.title : form.name.trim()
  if (!title) return say(t('cd.nameRequired'), 'err')
  if (adding.value && !validCover(form.cover_url)) return say(t('rc.coverInvalid'), 'err')
  if (!Number.isInteger(qty) || qty < 1 || qty > MAX_QTY) return say(t('rc.qtyRequired'), 'err')
  if (!validPrices(form)) return say(t('rc.priceRequired'), 'err')
  const base = { qty, cost, price, locationId: String(form.shelf ?? ''), assessment: form.assessment ?? {} }
  if (card.value) {
    const c = card.value
    cart.value.unshift({ ...base, cardId: c.id, title, subtitle: c.subtitle, cover_url: c.cover_url, oldPrice: c.price ?? null, stock: c.quantity ?? 0, isNew: false, nc: null })
  } else {
    const collection = { ...form.collection }
    const subtitle = form.subtitle.trim() || [collection.card_number, collection.set_name, collection.rarity, collection.language].filter(Boolean).join(' · ')
    const dup = cart.value.find(i => i.isNew && titleKey(i.title) === titleKey(title) &&
      titleKey(i.subtitle) === titleKey(subtitle) && collectionIdentity(i.nc.collection) === collectionIdentity(collection))
    if (dup) Object.assign(dup, { ...base, qty: Math.min(MAX_QTY, dup.qty + qty) })
    else cart.value.unshift({ ...base, cardId: null, title, subtitle, cover_url: form.cover_url.trim() ||
      (collection.photo ? 'data:image/jpeg;base64,' + collection.photo : null), oldPrice: null, stock: 0,
      isNew: true, setLabel: setLabel(cardSets.value.find((x) => String(x.id) === String(form.card_set_id))), nc: { title, subtitle, cover_url: form.cover_url.trim(), collection, card_set_id: form.card_set_id || null } })
  }
  say(t('cd.cartAdded', { name: title, n: qty }), 'ok')
  close()
  return true
}

async function saveDraft() {
  if (busy.value || cart.value.length || addToCart() !== true) return
  await confirm()
}

// ---------- cart ----------
async function confirm() {
  if (!cart.value.length || busy.value) return
  const errorKey = cartError()
  if (errorKey) return say(t(errorKey), 'err')
  busy.value = true
  say()
  try {
    const payload = { items: cart.value.map((i) => ({ card_id: i.cardId, new_card: i.nc, quantity: i.qty,
      cost_price: i.cost, sell_price: i.price, location_id: i.locationId || null, assessment: i.assessment })) }
    if (new Blob([JSON.stringify(payload)]).size >= 1024 * 1024) return say(t('cd.receiptTooLarge'), 'err')
    const r = await api.receiveCard(payload)
    cart.value = []
    result.value = r
  } catch (error) {
    say(t(error.code === 'cardCollectionMigration' ? 'cd.migrationRequired' : 'form.saveError'), 'err')
  } finally { busy.value = false }
}

let ctrl = null
onMounted(() => {
  ctrl = new AbortController()
  api.activeLocations(ctrl.signal).then((rows) => { locations.value = rows }).catch(() => {})
  api.cardSetOptions(ctrl.signal).then((rows) => { cardSets.value = rows; if (presetSet && adding.value) onCardSet() }).catch(() => {})
  if (presetSet) addNew()
})
onBeforeUnmount(() => { ctrl?.abort(); cancelAnalysis() })
</script>

<template>
  <div class="flex flex-wrap items-center justify-between gap-3">
    <div>
      <h1 class="flex items-center gap-2 text-2xl font-bold"><Icon name="scan" :size="28" />{{ t('nav.receive') }}</h1>
      <p class="mt-1 text-sm text-ink/70">{{ t('cd.scanReceiveHint') }}</p>
    </div>
  </div>
  <p v-if="msg.text" role="status" aria-live="polite" class="rounded-xl px-4 py-3 text-sm font-medium" :class="msgClass">{{ msg.text }}</p>

  <div v-if="result" class="card space-y-2 border-2 border-success/40 p-5" role="status">
    <p class="flex items-start gap-2 font-semibold text-success"><Icon name="check" :size="20" class="mt-0.5 shrink-0" :sw="2.5" /><span>{{ t('cd.batchDone', { no: result.receipt_no, titles: result.titles, units: result.units, cost: baht(result.total_cost) }) }}</span></p>
    <p class="text-sm text-ink/70">{{ t('rc.doneDetail', { n: result.new_cards ?? 0, p: result.price_changes ?? 0 }) }}</p>
    <p v-if="result.card_codes?.length" class="text-sm text-ink/70">{{ result.card_codes.join(' · ') }}</p>
  </div>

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
      <p v-else class="py-4 text-center text-sm text-ink/70">{{ t('rc.noResults') }}</p>
      <div class="mt-3 flex justify-center"><button type="button" class="btn gap-2" @click="addNew"><Icon name="plus" :size="16" :sw="2.5" />{{ t('cd.newCard') }}</button></div>
    </template>
  </section>

  <div class="grid items-start gap-6" :class="cart.length ? 'lg:grid-cols-3' : ''">
    <div class="space-y-4" :class="cart.length ? 'lg:col-span-2' : ''">
      <form ref="receiveForm" tabindex="-1" class="card space-y-4 border-2 border-primary/40 p-5" novalidate @submit.prevent="addToCart">
        <div v-if="card" class="flex gap-4">
          <Cover :src="card.cover_url" :title="card.title" kind="cards" class="h-28 w-20 shrink-0 rounded-lg" />
          <div class="min-w-0 flex-1 space-y-1.5">
            <span class="inline-flex rounded-full bg-success px-2.5 py-1 text-xs font-semibold text-white">{{ t('rc.foundBadge') }}</span>
            <h2 class="text-lg font-bold">{{ card.title }}</h2>
            <p class="text-xs text-ink/60">{{ [card.card_code, card.subtitle].filter(Boolean).join(' · ') }}</p>
            <p class="flex flex-wrap items-center gap-x-4 gap-y-1 text-sm text-ink/80">
              <StatusBadge :status="card.status" /><span>{{ t('book.remaining') }} {{ num(card.quantity) }} {{ t('unit.cards') }}</span>
              <span v-if="card.price != null">{{ t('cd.curPrice') }} <b>{{ baht(card.price) }}</b></span><span>{{ t('rc.curShelf') }} <b>{{ card.location_code || t('rc.none') }}</b></span>
            </p>
          </div>
        </div>
        <template v-else>
          <div class="flex flex-wrap items-center justify-between gap-3">
            <h2 class="flex items-center gap-2 text-lg font-bold"><Icon name="plus" :size="20" :sw="2.5" class="text-primary" />{{ t('cd.newCard') }}</h2>
            <div class="flex flex-wrap gap-2">
              <button type="button" class="btn gap-2" :disabled="!!analysing || busy" @click="cameraOpen = true"><Icon name="camera" :size="16" />{{ t('cp.cameraTitle') }}</button>
              <button type="button" class="btn gap-2" :disabled="!!analysing || busy" @click="photoInput?.click()"><Icon name="upload" :size="16" />{{ t('cp.photoUpload') }}</button>
              <button type="button" class="btn gap-2" :disabled="!!analysing || busy || (!form.name.trim() && !form.collection.card_number.trim())" @click="analyseCard()">
                <Icon name="scan" :size="16" />{{ t('cd.generateDetails') }}
              </button>
              <input ref="photoInput" type="file" accept="image/*" class="hidden" @change="selectPhoto">
            </div>
          </div>
          <p v-if="analysing" role="status" class="text-sm text-muted">{{ t('cd.readingDetails') }}</p>
          <div class="grid gap-3 sm:grid-cols-2">
            <label class="block text-sm font-medium">{{ t('cd.name') }} <span class="text-danger">*</span><input v-model="form.name" maxlength="150" data-autofocus :class="[INP, 'mt-1.5']"></label>
            <label class="block text-sm font-medium">{{ t('cd.subtitle') }}<input v-model="form.subtitle" maxlength="150" :class="[INP, 'mt-1.5']"></label>
          </div>
          <label class="block text-sm font-medium">{{ t('cs.pick') }}
            <select v-model="form.card_set_id" :class="[INP, 'mt-1.5']" @change="onCardSet"><option value="">{{ t('cs.none') }}</option><option v-for="cs in cardSets" :key="cs.id" :value="String(cs.id)">{{ setLabel(cs) }}</option></select>
          </label>
          <div class="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
            <label v-for="field in [
              ['name_th', 'cd.nameTh', 150], ['name_en', 'cd.nameEn', 150], ['name_jp', 'cd.nameJp', 150],
              ['category', 'cp.game', 64], ['set_name', 'cd.setName', 80], ['card_number', 'cp.number', 40],
              ['rarity', 'cp.rarity', 48], ['language', 'cp.language', 48],
            ]" :key="field[0]" class="block text-sm font-medium">
              {{ t(field[1]) }}<input v-model="form.collection[field[0]]" :maxlength="field[2]" :class="[INP, 'mt-1.5']">
            </label>
          </div>
          <label class="block text-sm font-medium">{{ t('rc.fCover') }}
            <input v-model="form.cover_url" type="url" inputmode="url" placeholder="https://..." maxlength="500" :class="[INP, 'mt-1.5']">
            <span class="mt-1 block text-xs font-normal text-ink/60">{{ t('rc.fCoverHint') }}</span>
          </label>
          <div v-if="form.collection.photo" class="flex items-center gap-3">
            <Cover :src="'data:image/jpeg;base64,' + form.collection.photo" :title="form.name" kind="cards" class="h-20 w-14 rounded-lg" />
            <button type="button" class="btn" @click="form.collection.photo = null">{{ t('cd.removePhoto') }}</button>
          </div>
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
          <div class="min-w-0 space-y-1.5">
            <label class="block text-sm font-medium">{{ t('rc.fPrice') }}
              <input v-model="form.price" data-sale-price type="number" min="0" step="0.01" inputmode="decimal" placeholder="0.00" :class="[INP, 'mt-1.5']">
            </label>
            <button ref="priceSearchButton" type="button" class="btn !min-h-9 gap-1.5 text-xs" :disabled="!!analysing || busy || !(card?.title ?? form.name).trim()" @click="showPriceSearch">
              <Icon name="search" :size="16" />{{ t('cp.find') }}
            </button>
          </div>
          <label class="block text-sm font-medium">{{ t('rc.fShelf') }}
            <select v-model="form.shelf" :class="[INP, 'mt-1.5']"><option value="">{{ card ? t('rc.curShelf') + ': ' + (card.location_code || t('rc.none')) : t('rc.shelfLater') }}</option><option v-for="l in locations" :key="l.id" :value="l.id">{{ l.code }} · {{ l.zone }}</option></select>
          </label>
        </div>
        <label v-if="form.assessment" class="block text-sm font-medium">{{ t('cd.assessmentNote') }}
          <input v-model="form.assessment.note" maxlength="500" :class="[INP, 'mt-1.5']">
        </label>
        <div class="flex justify-end gap-2">
          <button type="button" class="btn" @click="close">{{ t('action.cancel') }}</button>
          <button type="submit" class="btn" :disabled="busy || !!analysing"><Icon name="plus" :size="16" :sw="2.5" />{{ t('rc.addCart') }}</button>
          <button v-if="!cart.length" type="button" class="btn btn-primary" :disabled="busy || !!analysing" @click="saveDraft">
            <Icon name="check" :size="16" />{{ t('cd.saveReceive') }}
          </button>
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

    <aside v-if="cart.length" class="card space-y-4 p-5 lg:sticky lg:top-4">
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
  <CameraScanner v-if="cameraOpen" mode="photo" @photo="analyseCard" @close="cameraOpen = false" />
  <Modal v-if="priceCard" width="max-w-5xl" labelledby="receive-price-title" @close="closePriceSearch">
    <div class="sticky top-0 z-10 flex items-center justify-between gap-3 border-b border-line bg-surface px-4 py-3">
      <h2 id="receive-price-title" class="font-bold">{{ t('cp.find') }}</h2>
      <button type="button" class="btn !min-h-9 w-9 !px-0" data-autofocus :aria-label="t('action.close')" @click="closePriceSearch"><Icon name="close" :size="18" /></button>
    </div>
    <div class="space-y-3 p-3 sm:p-4">
      <CardPricePanel receiving :initial-card="priceCard" :initial-photo="form.collection.photo ? 'data:image/jpeg;base64,' + form.collection.photo : undefined"
        @use-card="adoptPrice" />
    </div>
  </Modal>
</template>
