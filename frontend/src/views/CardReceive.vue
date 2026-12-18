<script setup>
import { MAX_QTY, useReceiptCart } from '@/composables/useReceiptCart.js'
import { validPrice, validCover } from '@/utils/validation.js'
import { computed, nextTick, onBeforeUnmount, onMounted, reactive, ref } from 'vue'
import { api } from '@/api'
import { useRoute } from 'vue-router'
import { t } from '@/i18n'
import { search } from '@/stores/search.js'
import { useItemSearch } from '@/composables/useItemSearch.js'
import { baht, fmtDateTime, num, today } from '@/utils/format.js'
import { useLoader } from '@/composables/useLoader.js'
import { movementName } from '@/utils/lang.js'
import ErrorState from '@/components/ErrorState.vue'
import Cover from '@/components/Cover.vue'
import CardPricePanel from '@/components/CardPricePanel.vue'
import CameraScanner from '@/components/CameraScanner.vue'
import Icon from '@/components/Icon.vue'
import Modal from '@/components/Modal.vue'
import ReceiveStart from '@/components/ReceiveStart.vue'
import StatusBadge from '@/components/StatusBadge.vue'
import { prepareCardPhoto } from '@/utils/cardPhoto.js'
import { recognizedGame } from '@/utils/cardMarket.js'

const INP = 'h-10 w-full rounded-xl border border-line bg-surface px-3 text-sm font-medium focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary/30'
const SMALL = 'h-10 rounded-lg border border-line bg-surface px-2 text-sm font-semibold focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary/30'

const { found, state, reset } = useItemSearch('cards')
const { cart, totals, validPrices, cartError, step, onCartInput, onCartChange } = useReceiptCart('cards')
const card = ref(null) // existing card being restocked
const adding = ref(false) // the new-product form is open
const entryOpen = computed(() => !!card.value || adding.value)
const locations = ref([])
const busy = ref(false)
const result = ref(null)
const msg = reactive({ text: '', tone: 'ok' })
const emptyCollection = () => ({ name_th: '', name_en: '', name_jp: '', category: '', set_name: '', set_code: '', card_number: '', rarity: '', language: '', hp: '', illustrator: '', photo: null,
  ean13: '', units_per: '', product_code: '' })
// kind: single = one card (no cost kept), box = booster box, pack = booster pack (both found by EAN-13)
const form = reactive({ kind: 'single', name: '', subtitle: '', cover_url: '', qty: 1, cost: 0, price: '', shelf: '', collection: emptyCollection(), assessment: null, card_set_id: '' })
const EAN_RE = /^\d{13}$/
const kindOf = (c) => c?.product_type ?? 'single'
const isSingle = computed(() => (card.value ? kindOf(card.value) : form.kind) === 'single')
const receiveForm = ref(null)
const photoInput = ref(null)
const cameraOpen = ref(false)
const priceCard = ref(null)
const priceSearchButton = ref(null)
const analysing = ref('')
let analysisController
// today's card receipts, shown under the form
const { data: recent, status: recentStatus, load: loadRecent } = useLoader(signal =>
  api.listMovements({ from: today(), to: today(), activity: 'receive', item_type: 'cards', page: 1, limit: 5 }, signal))
const say = (text = '', tone = 'ok') => { msg.text = text; msg.tone = tone }
const msgClass = computed(() => ({ ok: 'bg-success/15 text-success', warn: 'bg-warning/15 text-warning', err: 'bg-danger-soft text-danger' }[msg.tone]))

function pick(c) {
  cancelAnalysis()
  reset(); say(); result.value = null
  const inCart = cart.value.find((i) => i.cardId === c.id)
  if (inCart) { inCart.qty = Math.min(MAX_QTY, inCart.qty + 1); return say(t('cd.inCart'), 'ok') }
  card.value = c; adding.value = false
  Object.assign(form, { kind: kindOf(c), qty: 1, cost: '', price: c.price ?? '', shelf: c.location_id ?? '', collection: emptyCollection(), assessment: null, card_set_id: '' })
  nextTick(() => receiveForm.value?.focus())
}
// Start screen: an EAN-13 opens that box / pack to restock it, or a new-product form when the barcode is not registered yet.
let eanCtrl
async function lookupEan(raw) {
  const code = String(raw ?? '').replace(/\D/g, '')
  if (!EAN_RE.test(code)) return say(t('cd.eanInvalid'), 'err')
  say(); result.value = null
  eanCtrl?.abort()
  const current = eanCtrl = new AbortController()
  try {
    const r = await api.cardByEan(code, current.signal)
    if (current.signal.aborted) return
    if (r.found) return pick(r.card)
    const inCart = cart.value.find((i) => i.isNew && i.nc?.collection?.ean13 === code)
    if (inCart) { inCart.qty = Math.min(MAX_QTY, inCart.qty + 1); return say(t('cd.inCart'), 'ok') }
    openNew('box', { ean13: code })
  } catch (error) {
    if (current.signal.aborted || error.name === 'AbortError') return
    say(t(error.code === 'cardCollectionMigration' ? 'cd.migrationRequired' : 'state.errorBody'), 'err')
  }
}
const startScan = computed(() => ({ badge: t('cd.startBox'), title: t('cd.startEanTitle'), icon: 'barcode', placeholder: t('cd.startEanPh'), button: t('cd.startScanBtn'), check: t('rc.check') }))
const photoBusy = ref(false)
const startFind = computed(() => ({ badge: t('cd.startSingle'), title: t('cd.startSingleTitle'), icon: 'cards', button: t('cd.startSearchBtn'), placeholder: t('cd.startSearchPh'), add: t('cd.newCard'),
  photo: t('cp.cameraTitle'), photoUpload: t('cd.photoSearch'), photoBusy: photoBusy.value }))
// a photo of the card: read it, list matching cards in stock; "add new card" right after reuses what was read
let photoRead = null // { term, response, stored }
let photoCtrl
async function searchByPhoto(file) {
  if (photoBusy.value) return
  photoBusy.value = true
  result.value = null
  say(t('cd.readingDetails'), 'ok')
  photoCtrl?.abort()
  const current = photoCtrl = new AbortController()
  try {
    const { data, stored } = await prepareCardPhoto(file)
    const response = await api.identifyCardPhoto(data, current.signal)
    if (current.signal.aborted) return
    if (!response.available) return say(t('cd.aiUnavailable'), 'warn')
    const term = response.card?.name?.trim() || response.card?.number?.trim()
    if (!term) return say(t('cd.photoNothing'), 'warn')
    photoRead = { term, response, stored }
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
function addNewSingle() {
  const fromPhoto = photoRead && search.value === photoRead.term ? photoRead : null
  openNew('single', { name: search.value })
  if (!fromPhoto) return
  form.collection.photo = fromPhoto.stored
  fillCardDraft(fromPhoto.response, true)
  say(t('cd.aiFilled'), 'ok')
}
// new box / pack: staff pick box or pack first, then the "find details" button looks the barcode up on the web
// and fills in what the form still leaves empty (the chosen type is kept)
let eanFilled = {} // values the last barcode lookup filled in (reset with the form)
async function fillFromEan() {
  const code = form.collection.ean13.trim()
  if (!EAN_RE.test(code)) return say(t('cd.eanInvalid'), 'err')
  if (analysing.value || busy.value) return
  analysing.value = 'ean'
  const current = analysisController = new AbortController()
  try {
    const { available, product, sources } = await api.identifyEan(code, form.kind, current.signal)
    if (current.signal.aborted || form.collection.ean13 !== code) return
    if (!available) return say(t('cd.aiUnavailable'), 'warn')
    if (!product) return say(t('cd.eanNotFoundWeb'), 'warn')
    const c = form.collection
    // fill a field that is empty or still holds what the previous lookup put there; never overwrite what staff typed
    const fill = (target, key, value) => {
      const current = String(target[key] ?? '').trim()
      if (value == null || value === '' || (current && current !== String(eanFilled[key] ?? ''))) return
      target[key] = value
      eanFilled[key] = String(value)
    }
    fill(form, 'name', product.name)
    fill(c, 'set_code', product.setCode)
    fill(c, 'product_code', product.productCode)
    fill(c, 'language', product.language)
    // the web says this barcode is the other type: keep the staff's pick, but do not fill packs per box / cards per pack
    const otherKind = product.kind && product.kind !== form.kind
    if (!otherKind) fill(c, 'units_per', product.unitsPer)
    if (otherKind && eanFilled.units_per != null && String(c.units_per).trim() === eanFilled.units_per) { c.units_per = ''; delete eanFilled.units_per }
    if (otherKind) return say(t('cd.eanOtherKind', { found: t(product.kind === 'box' ? 'cd.kindBox' : 'cd.kindPack'), picked: t(form.kind === 'box' ? 'cd.kindBox' : 'cd.kindPack') }), 'warn')
    say(t('cd.eanFilled', { sources: (sources ?? []).join(', ') || '–' }), 'ok')
  } catch (failure) {
    if (current.signal.aborted) return
    say(t(failure.status === 429 ? 'cd.eanLimited' : 'cd.aiFailed'), 'err')
  } finally {
    if (analysisController === current) analysing.value = ''
  }
}

// open the new-product form: a single card (from the search) or a box / pack (from an unknown barcode)
function openNew(kind, preset = {}) {
  cancelAnalysis()
  say(); result.value = null
  resetDraft(kind)
  if (preset.name) form.name = preset.name.slice(0, 150)
  if (preset.ean13) form.collection.ean13 = preset.ean13
  if (kind === 'single') reset()
  adding.value = true
  nextTick(() => receiveForm.value?.querySelector('[data-autofocus]')?.focus())
}
function setKind(kind) {
  form.kind = kind
}

function resetDraft(kind = 'single') {
  card.value = null
  eanFilled = {}
  Object.assign(form, { kind, name: '', subtitle: '', cover_url: '', qty: 1, cost: 0, price: '', shelf: '', collection: emptyCollection(), assessment: null, card_set_id: presetSet })
  onCardSet()
}
const titleKey = value => value.trim().toLowerCase()
const collectionIdentity = entry => [entry.product_type, entry.ean13, entry.product_code, entry.category, entry.set_name, entry.set_code, entry.card_number, entry.rarity, entry.language]
  .map(value => titleKey(String(value ?? ''))).join('|')
// the line under a product's name: card number · set · rarity · language, or set · packs per box · language · EAN
function describe(kind, c) {
  if (kind === 'single') {
    return [c.card_number, c.set_code || c.set_name, c.rarity, c.language].filter(Boolean).join(' · ')
  }
  const units = c.units_per ? t(kind === 'box' ? 'cd.unitsPerBox' : 'cd.unitsPerPack', { n: c.units_per }) : ''
  return [t(kind === 'box' ? 'cd.kindBox' : 'cd.kindPack'), c.product_code || c.set_code, units, c.language, c.ean13 && 'EAN ' + c.ean13].filter(Boolean).join(' · ')
}
function cardQuery() {
  const collection = form.collection
  const category = card.value?.categories?.[0] ?? collection.category
  return {
    name: card.value?.title ?? form.name,
    game: recognizedGame(category) || (category.trim() ? 'Other' : ''),
    number: collection.card_number, setCode: collection.set_code || collection.set_name, rarity: collection.rarity, language: collection.language,
  }
}

function fillCardDraft({ card: details, names }, fromPhoto) {
  if (!details) return false
  const name = (details.name ?? '').slice(0, 150)
  const collection = form.collection
  const read = {
    category: recognizedGame(details.game ?? '') || details.game,
    set_code: details.setCode, set_name: details.setName, card_number: details.number, hp: /^\d{1,5}$/.test(details.hp ?? '') ? details.hp : '', illustrator: details.illustrator, rarity: details.rarity, language: details.language,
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
    if (!value || (!fromPhoto && String(collection[field] ?? "").trim())) continue
    collection[field] = value
    filled = true
  }
  if (!form.subtitle.trim()) {
    form.subtitle = [collection.card_number, collection.set_code || collection.set_name, collection.rarity, collection.language].filter(Boolean).join(' · ').slice(0, 150)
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
  if (analysing.value || busy.value) return
  const existing = card.value
  const details = existing ?? form.collection
  const category = existing?.set_game || existing?.categories?.[0] || details.category || ''
  const query = isSingle.value ? {
    ...cardQuery(), game: recognizedGame(category) || 'Other',
    number: details.card_number, setCode: details.set_code || details.set_name,
    rarity: details.rarity, language: details.language,
  } : {
    kind: form.kind, name: existing?.title ?? form.name, ean: EAN_RE.test(details.ean13?.trim()) ? details.ean13.trim() : '',
    game: recognizedGame(category), setCode: details.set_code, productCode: details.product_code,
    language: details.language, unitsPer: details.units_per,
  }
  if (!query.name.trim() && !query.ean) return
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
const close = () => { cancelAnalysis(); adding.value = false; resetDraft() }
const stepQty = (d) => { form.qty = Math.min(MAX_QTY, Math.max(1, (+form.qty || 1) + d)) }

// /cards/receive?set=ID (from the card sets page) preselects that set for new cards
const presetSet = /^\d+$/.test(String(useRoute().query.set ?? '')) ? String(useRoute().query.set) : ''
// /cards/receive?set=ID only: the form has no set picker (cards are grouped by set code); the preset set fills the game, set code and name
const cardSets = ref([])
const setLabel = (s) => (s ? [s.game, s.code, s.name].filter(Boolean).join(' · ') : '')
function onCardSet() {
  const s = cardSets.value.find((x) => String(x.id) === String(form.card_set_id))
  if (!s) return
  if (!form.collection.category) form.collection.category = s.game
  if (!form.collection.set_code) form.collection.set_code = s.code
  if (!form.collection.set_name && s.name) form.collection.set_name = s.name
}

function addToCart() {
  if (analysing.value || busy.value) return
  // a single card's cost is not kept
  const qty = Number(form.qty), cost = isSingle.value ? 0 : parseFloat(form.cost), price = parseFloat(form.price)
  const title = card.value ? card.value.title : form.name.trim()
  if (!title) return say(t('cd.nameRequired'), 'err')
  if (!card.value && form.kind !== 'single' && !EAN_RE.test(form.collection.ean13.trim())) return say(t('cd.eanInvalid'), 'err')
  const hp = String(form.collection.hp ?? '').trim()
  if (!card.value && form.kind === 'single' && hp && !/^\d{1,5}$/.test(hp)) return say(t('cd.hpInvalid'), 'err')
  if (adding.value && !validCover(form.cover_url)) return say(t('rc.coverInvalid'), 'err')
  if (!Number.isInteger(qty) || qty < 1 || qty > MAX_QTY) return say(t('rc.qtyRequired'), 'err')
  if (!validPrices({ cost: isSingle.value ? 0 : form.cost, price: form.price })) return say(t('rc.priceRequired'), 'err')
  const base = { qty, cost, price, locationId: String(form.shelf ?? ''), assessment: form.assessment ?? {}, kind: card.value ? kindOf(card.value) : form.kind }
  if (card.value) {
    const c = card.value
    cart.value.unshift({ ...base, cardId: c.id, title, subtitle: c.subtitle, cover_url: c.cover_url, oldPrice: c.price ?? null, stock: c.quantity ?? 0, isNew: false, nc: null })
  } else {
    const single = form.kind === 'single'
    const sealed = single ? {} : { category: '', set_name: '', card_number: '', rarity: '', name_th: '', name_en: '', name_jp: '', photo: null }
    const collection = { ...form.collection, ...sealed, product_type: form.kind, ean13: single ? '' : form.collection.ean13.trim(),
      product_code: single ? '' : form.collection.product_code.trim(),
      units_per: single ? '' : form.collection.units_per, hp: single ? String(form.collection.hp ?? '').trim() : '', illustrator: single ? form.collection.illustrator.trim() : '' }
    const subtitle = describe(form.kind, collection).slice(0, 150)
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
    loadRecent()
  } catch (error) {
    say(t(error.code === 'cardCollectionMigration' ? 'cd.migrationRequired' : 'form.saveError'), 'err')
  } finally { busy.value = false }
}

let ctrl = null
onMounted(() => {
  ctrl = new AbortController()
  loadRecent()
  api.activeLocations(ctrl.signal).then((rows) => { locations.value = rows }).catch(() => {})
  api.cardSetOptions(ctrl.signal).then((rows) => { cardSets.value = rows; if (presetSet && adding.value) onCardSet() }).catch(() => {})
  if (presetSet) openNew('single')
})
onBeforeUnmount(() => { ctrl?.abort(); cancelAnalysis() })
</script>

<template>
  <div class="flex flex-wrap items-center justify-between gap-3">
    <div>
      <h1 class="flex items-center gap-2 text-2xl font-bold"><Icon name="scan" :size="28" />{{ t('nav.receive') }}</h1>
    </div>
  </div>
  <p v-if="msg.text && !entryOpen" role="status" aria-live="polite" class="rounded-xl px-4 py-3 text-sm font-medium" :class="msgClass">{{ msg.text }}</p>

  <div v-if="result" class="card space-y-2 border-2 border-success/40 p-5" role="status">
    <p class="flex items-start gap-2 font-semibold text-success"><Icon name="check" :size="20" class="mt-0.5 shrink-0" :sw="2.5" /><span>{{ t('cd.batchDone', { no: result.receipt_no, titles: result.titles, units: result.units, cost: baht(result.total_cost) }) }}</span></p>
    <p class="text-sm text-ink/70">{{ t('rc.doneDetail', { n: result.new_cards ?? 0, p: result.price_changes ?? 0 }) }}</p>
    <p v-if="result.card_codes?.length" class="text-sm text-ink/70">{{ result.card_codes.join(' · ') }}</p>
  </div>

  <ReceiveStart :scan="startScan" :find="startFind" @code="lookupEan" @add="addNewSingle" @photo="searchByPhoto" />

  <section v-if="search && state !== 'idle'" class="card p-4">
    <div v-if="state === 'loading'" role="status" :aria-label="t('state.loading')" class="space-y-2"><div class="skeleton h-12"></div><div class="skeleton h-12"></div></div>
    <p v-else-if="state === 'error'" role="alert" class="text-danger">{{ t('state.errorBody') }}</p>
    <template v-else>
      <h2 class="mb-3 text-base font-bold">{{ t('rc.searchResults') }}</h2>
      <ul v-if="found.length" class="divide-y divide-line">
        <li v-for="c in found" :key="c.id" class="flex items-center gap-3 py-2">
          <Cover :src="c.cover_url" :title="c.title" kind="cards" class="h-14 w-10 shrink-0 rounded-lg" />
          <div class="min-w-0 flex-1"><p class="truncate font-semibold">{{ c.title }}</p><p class="truncate text-xs text-ink/60">{{ c.subtitle }} · {{ t('book.remaining') }} {{ num(c.quantity) }}</p></div>
          <StatusBadge :status="c.status" />
          <button type="button" class="btn btn-primary !min-h-9 !px-3 !text-[13px]" @click="pick(c)">{{ t('rc.pick') }}</button>
        </li>
      </ul>
      <p v-else class="py-4 text-center text-sm text-ink/70">{{ t('cd.noResults') }}</p>
    </template>
  </section>

  <div class="grid items-start gap-5" :class="cart.length ? 'lg:grid-cols-3' : ''">
    <div class="space-y-4" :class="cart.length ? 'lg:col-span-2' : ''">
      <!-- restocking a product or adding a new one opens as a floating card over the page, like the books page -->
      <Teleport v-if="entryOpen" to="body">
      <div class="entry-modal modal-root" @keydown.esc="close()">
      <form ref="receiveForm" tabindex="-1" class="card space-y-4 border-2 border-primary/40 p-5" role="dialog" aria-modal="true" novalidate @submit.prevent="addToCart">
        <div v-if="card" class="flex gap-4">
          <Cover :src="card.cover_url" :title="card.title" kind="cards" class="h-28 w-20 shrink-0 rounded-lg" />
          <div class="min-w-0 flex-1 space-y-1.5">
            <span class="inline-flex rounded-full bg-success px-2.5 py-1 text-xs font-semibold text-white">{{ t('rc.foundBadge') }}</span>
            <span v-if="!isSingle" class="ml-1.5 inline-flex rounded-full bg-primary px-2.5 py-1 text-xs font-semibold text-white">{{ t(kindOf(card) === 'box' ? 'cd.kindBox' : 'cd.kindPack') }}</span>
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
            <h2 class="flex items-center gap-2 text-lg font-bold"><Icon :name="isSingle ? 'cards' : 'box'" :size="20" class="text-primary" />{{ t(isSingle ? 'cd.newSingle' : 'cd.newSealed') }}</h2>
            <button v-if="!isSingle" type="button" class="btn gap-2" :disabled="!!analysing || busy || !EAN_RE.test(form.collection.ean13.trim())" @click="fillFromEan">
              <Icon name="search" :size="16" />{{ t('cd.eanFind') }}
            </button>
            <div v-else class="flex flex-wrap gap-2">
              <button type="button" class="btn gap-2" :disabled="!!analysing || busy" @click="cameraOpen = true"><Icon name="camera" :size="16" />{{ t('cp.cameraTitle') }}</button>
              <button type="button" class="btn gap-2" :disabled="!!analysing || busy" @click="photoInput?.click()"><Icon name="upload" :size="16" />{{ t('cp.photoUpload') }}</button>
              <button type="button" class="btn gap-2" :disabled="!!analysing || busy || (!form.name.trim() && !form.collection.card_number.trim())" @click="analyseCard()">
                <Icon name="scan" :size="16" />{{ t('cd.generateDetails') }}
              </button>
              <input ref="photoInput" type="file" accept="image/*" class="hidden" @change="selectPhoto">
            </div>
          </div>
          <p v-if="analysing" role="status" class="text-sm text-muted">{{ t(analysing === 'ean' ? 'cd.eanSearching' : 'cd.readingDetails') }}</p>
          <template v-if="!isSingle">
            <p class="text-sm text-ink/70">{{ t('cd.sealedHint') }}</p>
            <div class="grid grid-cols-2 gap-2" role="radiogroup" :aria-label="t('cd.productType')">
              <button v-for="k in ['box', 'pack']" :key="k" type="button" role="radio" :aria-checked="form.kind === k" class="btn" :class="form.kind === k ? 'btn-primary' : ''" @click="setKind(k)">
                {{ t(k === 'box' ? 'cd.kindBox' : 'cd.kindPack') }}
              </button>
            </div>
          </template>
          <!-- box / pack: product name, product code, EAN-13, set code, packs per box or cards per pack, language -->
          <template v-if="!isSingle">
            <div class="grid gap-3 sm:grid-cols-2">
              <label class="block text-sm font-medium">{{ t('cd.productName') }} <span class="text-danger">*</span><input v-model="form.name" maxlength="150" data-autofocus placeholder="Aura Seeker" :class="[INP, 'mt-1.5']"></label>
              <label class="block text-sm font-medium">{{ t('cd.productCode') }}<input v-model="form.collection.product_code" maxlength="40" placeholder="MEGA M7" :class="[INP, 'mt-1.5']"></label>
            </div>
            <div class="grid gap-3 sm:grid-cols-2">
              <label class="block text-sm font-medium">EAN-13 <span class="text-danger">*</span><input v-model="form.collection.ean13" inputmode="numeric" maxlength="13" autocomplete="off" :class="[INP, 'mt-1.5']"></label>
              <label class="block text-sm font-medium">{{ t('cd.setCode') }}<input v-model="form.collection.set_code" maxlength="40" placeholder="M7" :class="[INP, 'mt-1.5']"></label>
            </div>
            <div class="grid gap-3 sm:grid-cols-2">
              <label class="block text-sm font-medium">{{ t(form.kind === 'box' ? 'cd.packsPerBox' : 'cd.cardsPerPack') }}<input v-model="form.collection.units_per" type="number" min="1" max="10000" inputmode="numeric" :placeholder="form.kind === 'box' ? '30' : '5'" :class="[INP, 'mt-1.5']"></label>
              <label class="block text-sm font-medium">{{ t('cp.language') }}<input v-model="form.collection.language" maxlength="48" placeholder="Japanese" :class="[INP, 'mt-1.5']"></label>
            </div>
          </template>
          <template v-else>
            <div class="grid gap-3 sm:grid-cols-2">
              <label class="block text-sm font-medium">{{ t('cd.name') }} <span class="text-danger">*</span><input v-model="form.name" maxlength="150" data-autofocus :class="[INP, 'mt-1.5']"></label>
              <label class="block text-sm font-medium">{{ t('cp.game') }}<input v-model="form.collection.category" maxlength="64" placeholder="Pokémon TCG" :class="[INP, 'mt-1.5']"></label>
            </div>
            <div class="grid gap-3 sm:grid-cols-2">
              <label class="block text-sm font-medium">{{ t('cd.setName') }}<input v-model="form.collection.set_name" maxlength="80" placeholder="Violet ex" :class="[INP, 'mt-1.5']"></label>
              <label class="block text-sm font-medium">{{ t('cd.setCode') }}<input v-model="form.collection.set_code" maxlength="40" placeholder="SV1V" :class="[INP, 'mt-1.5']"></label>
            </div>
            <div class="grid gap-3 sm:grid-cols-3">
              <label class="block text-sm font-medium">{{ t('cp.number') }}<input v-model="form.collection.card_number" maxlength="40" placeholder="028/078" :class="[INP, 'mt-1.5']"></label>
              <label class="block text-sm font-medium">{{ t('cp.rarity') }}<input v-model="form.collection.rarity" maxlength="48" placeholder="RR" :class="[INP, 'mt-1.5']"></label>
              <label class="block text-sm font-medium">{{ t('cp.language') }}<input v-model="form.collection.language" maxlength="48" placeholder="Japanese" :class="[INP, 'mt-1.5']"></label>
            </div>
            <div class="grid gap-3 sm:grid-cols-2">
              <label class="block text-sm font-medium">HP<input v-model="form.collection.hp" type="number" min="1" max="99999" inputmode="numeric" placeholder="330" :class="[INP, 'mt-1.5']"></label>
              <label class="block text-sm font-medium">{{ t('cd.illustrator') }}<input v-model="form.collection.illustrator" maxlength="80" placeholder="hncl" :class="[INP, 'mt-1.5']"></label>
            </div>
            <div v-if="form.collection.photo" class="flex items-center gap-3">
              <Cover :src="'data:image/jpeg;base64,' + form.collection.photo" :title="form.name" kind="cards" class="h-20 w-14 rounded-lg" />
              <button type="button" class="btn" @click="form.collection.photo = null">{{ t('cd.removePhoto') }}</button>
            </div>
          </template>
        </template>

        <div class="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
          <div class="block text-sm font-medium">{{ t('rc.fQty') }}
            <div class="mt-1.5 flex items-center gap-1">
              <button type="button" class="btn !min-h-11 w-11 !px-0" :aria-label="t('rc.dec')" @click="stepQty(-1)"><Icon name="minus" :size="16" :sw="2.5" /></button>
              <input v-model="form.qty" type="number" min="1" :max="MAX_QTY" :aria-label="t('rc.fQty')" :class="[INP, '!px-1 text-center font-bold']">
              <button type="button" class="btn !min-h-11 w-11 !px-0" :aria-label="t('rc.inc')" @click="stepQty(1)"><Icon name="plus" :size="16" :sw="2.5" /></button>
            </div>
          </div>
          <label v-if="!isSingle" class="block text-sm font-medium">{{ t('rc.fCost') }}<input v-model="form.cost" type="number" min="0" step="0.01" inputmode="decimal" placeholder="0.00" :class="[INP, 'mt-1.5']"></label>
          <div class="min-w-0 space-y-1.5">
            <label class="block text-sm font-medium">{{ t('rc.fPrice') }}
              <input v-model="form.price" data-sale-price type="number" min="0" step="0.01" inputmode="decimal" placeholder="0.00" :class="[INP, 'mt-1.5']">
            </label>
            <button ref="priceSearchButton" type="button" class="btn !min-h-9 gap-1.5 text-xs"
              :disabled="!!analysing || busy || (!(card?.title ?? form.name).trim() && (isSingle || !EAN_RE.test(form.collection.ean13.trim())))"
              @click="showPriceSearch">
              <Icon name="search" :size="16" />{{ t('cp.find') }}
            </button>
          </div>
          <label class="block text-sm font-medium">{{ t('rc.fShelf') }}
            <select v-model="form.shelf" :class="[INP, 'mt-1.5']"><option value="">{{ card ? t('rc.curShelf') + ': ' + (card.location_code || t('rc.none')) : t('rc.shelfLater') }}</option><option v-for="l in locations" :key="l.id" :value="l.id">{{ l.code }} · {{ l.zone }}</option></select>
          </label>
        </div>
        <p v-if="msg.text" role="alert" class="rounded-xl px-4 py-3 text-sm font-medium" :class="msgClass">{{ msg.text }}</p>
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
      </div>
      </Teleport>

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
            <label v-if="it.kind !== 'single'" class="block text-[11px] font-medium text-ink/60">{{ t('rc.fCostShort') }}<input type="number" min="0" step="0.01" :value="it.cost" :class="[SMALL, 'mt-0.5 block w-24']" @input="onCartInput(it, 'cost', $event)" @change="onCartChange(it, 'cost', $event)"></label>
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
        <button type="button" class="btn btn-primary !min-h-11" :disabled="!cart.length || busy" @click="confirm"><Icon name="check" :size="18" :sw="2.5" />{{ busy ? t('rc.saving') : t('rc.confirm') }}</button>
        <button type="button" class="btn" :disabled="!cart.length || busy" @click="cart = []; say()">{{ t('rc.clear') }}</button>
      </div>
    </aside>
  </div>

  <!-- today's card receipts -->
  <section class="card overflow-hidden">
    <div class="flex items-center gap-3 px-5 py-4">
      <span class="text-primary"><Icon name="history" :size="24" /></span>
      <h2 class="flex-1 text-base font-bold">{{ t('rc.recent') }}</h2>
      <RouterLink to="/movements" class="hidden items-center gap-1 text-sm font-semibold text-primary hover:underline sm:flex">{{ t('rc.viewAll') }}<Icon name="chevronRight" :size="16" /></RouterLink>
      <button type="button" class="btn gap-1.5 !rounded-full !min-h-9 !px-3.5 !text-[13px]" :disabled="recentStatus === 'loading'" @click="loadRecent()"><Icon name="refresh" :size="16" class="text-primary" />{{ t('rc.refresh') }}</button>
    </div>
    <div v-if="recentStatus === 'loading'" class="space-y-2 px-5 pb-5"><div class="skeleton h-9"></div><div class="skeleton h-9"></div></div>
    <ErrorState v-else-if="recentStatus === 'error'" @retry="loadRecent()" />
    <div v-else-if="recent?.items?.length" class="overflow-x-auto">
      <table class="w-full min-w-[680px] text-sm">
        <thead class="bg-secondary/40"><tr><th v-for="k in ['mv.colDate', 'mv.colItem', 'mv.colQty', 'mv.colBy', 'mv.colNote']" :key="k" scope="col" class="px-5 py-2.5 text-left text-sm font-semibold text-ink/80">{{ t(k) }}</th></tr></thead>
        <tbody>
          <tr v-for="m in recent.items" :key="m.id" class="border-t border-line">
            <td class="whitespace-nowrap px-5 py-3">{{ fmtDateTime(m.at) }}</td>
            <td class="px-5 py-3"><div class="flex items-center gap-3"><Cover :src="m.cover_url" :title="movementName(m)" kind="cards" class="h-11 w-8 shrink-0 rounded-md" /><span class="font-medium">{{ movementName(m) }}</span></div></td>
            <td class="px-5 py-3"><span v-if="m.quantity != null" class="rounded-full bg-success/12 px-3 py-1 font-semibold text-success">+{{ num(m.quantity) }}</span><span v-else>–</span></td>
            <td class="whitespace-nowrap px-5 py-3">{{ m.operator }}</td>
            <td class="px-5 py-3 text-ink/80">{{ m.note || '–' }}</td>
          </tr>
        </tbody>
      </table>
    </div>
    <div v-else class="flex flex-col items-center gap-1 px-5 py-6 text-center">
      <span class="text-primary"><Icon name="history" :size="36" /></span>
      <h3 class="mt-1 font-bold">{{ t('rc.recentEmptyTitle') }}</h3>
      <p class="text-sm text-ink/70">{{ t('cd.recentEmptyBody') }}</p>
    </div>
  </section>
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
