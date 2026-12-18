<script setup>
import { computed, onBeforeUnmount, onMounted, reactive, ref, watch } from 'vue'
import { useRoute } from 'vue-router'
import { api } from '@/api'
import Icon from '@/components/Icon.vue'
import CameraScanner from '@/components/CameraScanner.vue'
import { prepareCardPhoto } from '@/utils/cardPhoto.js'
import { t, getLang } from '@/i18n'
import { CARD_MARKETS, CURRENCIES, GAMES, MAX_MARKET_OFFERS, amountInBaht, cardKey, externalCardSearch, importMarketBackup, marketSummary, mergeMarketHistory, recognizedGame, safeCard, safeOffer, thaiMarketAverage } from '@/utils/cardMarket.js'

const props = defineProps({ receiving: Boolean, initialCard: Object, initialPhoto: String })
const emit = defineEmits(['use-card'])
const storageKey = 'inventory.card-prices.v1'
const route = useRoute()
const form = reactive(safeCard(props.initialCard ?? { game: 'Pokémon', name: route.query.name }))
const kindLabels = { single: 'cp.singleProduct', pack: 'cd.kindPack', box: 'cd.kindBox' }
const isSealed = computed(() => mode.value === 'single' && form.kind !== 'single')
const fields = computed(() => {
  if (mode.value === 'batch') return ['language', 'condition']
  return isSealed.value ? ['name', 'ean', 'setCode', 'language'] : ['name', 'number', 'setCode', 'language', 'rarity', 'condition']
})
const canSearch = computed(() => isSealed.value
  ? (!form.ean.trim() || /^\d{13}$/.test(form.ean.trim())) && Boolean(form.name.trim() || form.ean.trim())
  : Boolean(form.game && form.name.trim()))
const inputClass = 'mt-1 h-10 w-full rounded-xl border border-line bg-surface px-3 text-sm focus-visible:outline-2 focus-visible:outline-primary'
const result = ref(null)
const busy = ref(false)
const message = ref('')
const error = ref('')
const copyNotice = ref('')
const fileInput = ref(null)
const photoInput = ref(null)
const mode = ref('single')
const batchText = ref('')
const batchResults = ref([])
const photoBusy = ref(false)
const photoPreview = ref(props.initialPhoto ? { key: cardKey(form), url: props.initialPhoto } : null)
const cameraOpen = ref(false)
const exchangeRates = ref([])
let ratesController
const retryUntil = { search: 0, photo: 0 }
const retryIn = reactive({ search: 0, photo: 0 })
let retryTimer
let photoController
const samples = [
  { game: 'Pokémon', name: 'Area Zero Underdepths', number: '135/102', setCode: 'SV7', rarity: 'UR' },
  { game: 'Pokémon', name: 'Inteleon VMAX', setCode: 'S1a' },
  { game: 'Pokémon', name: 'Pikachu ex', setCode: 'SV8', rarity: 'SAR' },
  { game: 'One Piece', name: 'Monkey D. Luffy', number: 'OP05-119', setCode: 'OP05', rarity: 'SEC' },
]
const pinnedOnly = ref(false)
const history = ref(readHistory())
let controller
const manual = reactive({ open: false, source: '', url: '', price: '', currency: 'THB' })
const marketRows = computed(() => {
  if (!result.value) return []
  return result.value.offers.map(offer => {
    const { source } = offer
    const market = Object.hasOwn(CARD_MARKETS, source) ? CARD_MARKETS[source] : null
    return { source, label: market?.label ?? source, domain: market?.domain, offer, link: offer.url, baht: amountInBaht(offer, exchangeRates.value) }
  })
})
const thaiAverage = computed(() => thaiMarketAverage(result.value?.offers ?? []))
const summary = computed(() => marketSummary(result.value?.offers ?? [], exchangeRates.value))
const recommendedBaht = computed(() => summary.value ? Math.max(1, Math.round(summary.value.recommended)) : null)
const needsRates = computed(() => result.value?.offers.some(offer => offer.currency !== 'THB'))
const resultPhoto = computed(() => photoPreview.value?.key === cardKey(result.value?.card) ? photoPreview.value.url : '')
const externalLinks = computed(() => externalCardSearch(safeCard(form)))
const shownHistory = computed(() => pinnedOnly.value ? history.value.filter(row => row.pinned) : history.value)

onMounted(() => {
  if (props.initialCard && canSearch.value) runSearch()
})

watch(needsRates, async needed => {
  if (!needed || ratesController || exchangeRates.value.length) return
  ratesController = new AbortController()
  try {
    const { rates } = await api.cardExchangeRates(ratesController.signal)
    exchangeRates.value = rates
  } catch { /* Original prices remain available. */ }
  finally { ratesController = null }
})

function readHistory() {
  try {
    const data = JSON.parse(localStorage.getItem(storageKey) ?? '[]')
    return Array.isArray(data) ? data.slice(0, 200).flatMap(row => {
      const card = safeCard(row?.card)
      if (!card.name && !card.ean) return []
      const offers = Array.isArray(row.offers) ? row.offers.slice(0, MAX_MARKET_OFFERS).map(safeOffer).filter(Boolean) : []
      return [{ card, offers, savedAt: typeof row.savedAt === 'string' ? row.savedAt : '', imported: row.imported === true, pinned: row.pinned === true }]
    }) : []
  } catch { return [] }
}
function persist() {
  try { localStorage.setItem(storageKey, JSON.stringify(history.value)) }
  catch { error.value = 'cp.storageError' }
}
function remember(entry) {
  history.value = mergeMarketHistory(history.value, [entry])
  persist()
}
function displayPrice(price, currency) {
  return new Intl.NumberFormat(getLang(), { style: 'currency', currency, maximumFractionDigits: 2 }).format(price)
}
function displayDate(value) {
  const date = new Date(value)
  return value && Number.isFinite(date.getTime()) ? new Intl.DateTimeFormat(getLang(), { dateStyle: 'medium', timeStyle: 'short' }).format(date) : '–'
}
function refreshResult() {
  mode.value = 'single'
  Object.assign(form, result.value.card)
  runSearch({ refresh: true })
}

function applyToReceiving(price) {
  const { card } = result.value
  const reading = photoPreview.value?.key === cardKey(card) ? photoPreview.value : null
  const round = value => value == null || value > 99999999.99 ? null : Number(value.toFixed(2))
  const market = summary.value
  const sources = marketRows.value.filter(row => row.offer).map(row => ({
    name: row.label + (row.offer.kind === 'auctionBid' ? ' · ' + t('cp.auctionBid') : ''),
    url: row.offer.url || null,
  }))
  emit('use-card', {
    card, price, names: reading?.names, photo: reading?.stored,
    assessment: {
      low: round(market?.low), high: round(market?.high), sources,
      fast: round(market?.quickLow), mid: round(market?.recommended),
      suggest_high: round(market ? Math.max(market.high, market.recommended) : null),
      note: market ? t(thaiAverage.value ? 'cp.recommendedThaiBasis' : 'cp.recommendedOverallBasis') : '',
    },
  })
}
function expandResult() {
  mode.value = 'single'
  Object.assign(form, result.value.card)
  runSearch({ deep: true })
}
async function copyResult() {
  const { card } = result.value
  const lines = [[card.name, card.game, card.kind !== 'single' && t(kindLabels[card.kind]), card.number, card.setCode, card.ean].filter(Boolean).join(' · ')]
  for (const row of marketRows.value) {
    if (row.offer) lines.push([row.label, row.offer.kind === 'auctionBid' ? t('cp.auctionBid') : '',
      displayPrice(row.offer.price, row.offer.currency), row.link].filter(Boolean).join(' '))
  }
  if (summary.value) lines.push(t('cp.recommended') + ' ' + displayPrice(summary.value.recommended, 'THB'))
  try {
    await navigator.clipboard.writeText(lines.join('\n'))
    copyNotice.value = 'cp.copied'
  } catch { copyNotice.value = 'cp.copyFailed' }
}
function openEntry(entry) {
  controller?.abort()
  busy.value = false
  if (entry.card.kind !== 'single') mode.value = 'single'
  Object.assign(form, entry.card)
  result.value = entry
  message.value = error.value = ''
  manual.open = false
}

async function lookup(card, signal, options) {
  const latest = history.value.find(entry => cardKey(entry.card) === cardKey(card))
  const saved = { card, offers: [], savedAt: '', imported: false, pinned: latest?.pinned ?? false }
  const response = await api.searchCardPrices(card, signal, options)
  const search = { canSearchDeeper: response.canSearchDeeper === true, expanded: response.expanded === true }
  const found = response.offers.map(safeOffer).filter(offer => offer?.url)
  if (!response.available || !found.length) {
    return { entry: { ...(latest ?? saved), ...search }, notice: response.available ? 'cp.noPrices' : 'cp.notConfigured' }
  }
  const manualOffers = (latest?.offers ?? []).filter(offer => offer.manual)
  const offers = new Map([...manualOffers, ...found.filter(offer => !manualOffers.some(savedOffer => savedOffer.source === offer.source))]
    .map(offer => [offer.source, offer]))
  return { entry: { ...saved, ...search, offers: [...offers.values()].slice(0, MAX_MARKET_OFFERS), savedAt: response.searchedAt }, notice: '' }
}

function pauseRequest(action, seconds) {
  retryUntil[action] = Date.now() + seconds * 1000
  retryIn[action] = seconds
  clearInterval(retryTimer)
  retryTimer = setInterval(() => {
    const now = Date.now()
    for (const key of Object.keys(retryUntil)) retryIn[key] = Math.max(0, Math.ceil((retryUntil[key] - now) / 1000))
    if (!retryIn.search && !retryIn.photo) clearInterval(retryTimer)
  }, 1000)
}

function searchErrorKey(status) {
  if (status === 429) return 'cp.searchLimited'
  if (status === 400) return 'cp.searchInvalid'
  return 'cp.searchFailed'
}

async function runSearch(options = {}) {
  if (mode.value !== 'single' || busy.value || photoBusy.value || retryIn.search || !canSearch.value) return
  // nameOnly: the card name and game only (number, set, rarity and condition left out), to find more listings
  const card = safeCard(options.nameOnly ? { game: form.game, name: form.name, language: form.language, kind: form.kind } : form)
  const latest = history.value.find(entry => cardKey(entry.card) === cardKey(card))
  const saved = { card, offers: [], savedAt: '', imported: false, pinned: latest?.pinned ?? false }
  result.value = options.deep ? result.value : latest ?? saved
  manual.open = false
  message.value = error.value = ''
  busy.value = true
  controller?.abort()
  const current = controller = new AbortController()
  try {
    const { entry, notice } = await lookup(card, current.signal, options)
    if (current.signal.aborted) return
    result.value = entry
    message.value = notice
    if (!notice) remember(entry)
  } catch (failure) {
    if (!current.signal.aborted) {
      if (failure.status === 429) pauseRequest('search', failure.retryAfter)
      error.value = searchErrorKey(failure.status)
    }
  } finally {
    if (controller === current) busy.value = false
  }
}

async function runBatch() {
  const lines = batchText.value.split(/\r?\n/).filter(line => line.trim())
  if (busy.value || photoBusy.value || retryIn.search || !form.game || !lines.length) return
  error.value = message.value = ''
  if (lines.length > 5) { error.value = 'cp.batchLimit'; return }
  const cards = lines.map(line => {
    const [name, number, setCode, language] = line.split('|')
    return safeCard({ ...form, kind: 'single', name, number, setCode, language: language || form.language })
  })
  if (cards.some(card => !card.name)) { error.value = 'cp.batchInvalid'; return }
  batchResults.value = [...new Map(cards.map(card => [cardKey(card), card])).values()].map(card => ({
    entry: history.value.find(row => cardKey(row.card) === cardKey(card)) ??
      { card, offers: [], savedAt: '', imported: false, pinned: false },
    status: 'cp.batchPending',
  }))
  result.value = null
  busy.value = true
  const current = controller = new AbortController()
  try {
    for (const item of batchResults.value) {
      try {
        const { entry, notice } = await lookup(item.entry.card, current.signal)
        if (current.signal.aborted) break
        item.entry = entry
        item.status = notice || 'cp.batchDone'
        if (!notice) remember(entry)
        if (notice === 'cp.notConfigured') { message.value = notice; break }
      } catch (failure) {
        if (current.signal.aborted) break
        item.status = searchErrorKey(failure.status)
        if (failure.status === 429) {
          pauseRequest('search', failure.retryAfter)
          error.value = item.status
          break
        }
      }
    }
  } finally {
    if (controller === current) busy.value = false
  }
}

function pickSample(sample) {
  Object.assign(form, safeCard(sample))
  result.value = null
  error.value = message.value = ''
}

function clearSearch() {
  Object.assign(form, safeCard({ game: form.game, kind: form.kind }))
  result.value = null
  error.value = message.value = ''
  manual.open = false
}

function selectPhoto(event) {
  const [file] = event.target.files ?? []
  event.target.value = ''
  identifyPhoto(file)
}

async function identifyPhoto(file) {
  cameraOpen.value = false
  if (!file || photoBusy.value || busy.value || retryIn.photo) return
  message.value = error.value = ''
  photoBusy.value = true
  const current = photoController = new AbortController()
  try {
    const { data, stored } = await prepareCardPhoto(file)
    if (current.signal.aborted) return
    const response = await api.identifyCardPhoto(data, current.signal)
    if (current.signal.aborted) return
    if (!response.available) { message.value = 'cp.notConfigured'; return }
    if (!response.card) { message.value = 'cp.photoEmpty'; return }
    const recognized = safeCard(response.card)
    recognized.game = recognizedGame(recognized.game)
    Object.assign(form, recognized, { condition: form.condition })
    photoPreview.value = { key: cardKey(form), url: 'data:image/jpeg;base64,' + data, stored, names: response.names }
    result.value = null
    message.value = recognized.game ? 'cp.photoReady' : 'cp.photoPickGame'
  } catch (failure) {
    if (!current.signal.aborted) {
      if (failure.status === 429) pauseRequest('photo', failure.retryAfter)
      error.value = failure.status === 429 ? 'cp.photoLimited' :
        ['cam.imageSize', 'cp.photoLarge'].includes(failure.message) ? failure.message : 'cp.photoFailed'
    }
  } finally {
    photoBusy.value = false
  }
}
function saveManual() {
  if (!result.value) return
  const offer = safeOffer({ ...manual, manual: true })
  if (!offer || (!manual.source && !offer.url)) { error.value = 'cp.invalidManualOffer'; return }
  error.value = ''
  result.value = { ...result.value, offers: [...result.value.offers.filter(row => row.source !== offer.source), offer] }
  if (!result.value.savedAt) result.value.savedAt = new Date().toISOString()
  manual.open = false
  remember(result.value)
}
function editManual(row) {
  Object.assign(manual, { open: true, source: row?.source ?? '', url: row?.link ?? '', price: row?.offer.price ?? '', currency: row?.offer.currency ?? 'THB' })
}
function togglePin() {
  if (!result.value) return
  const key = cardKey(result.value.card)
  const pinned = !result.value.pinned
  history.value = history.value.map(row => cardKey(row.card) === key ? { ...row, pinned } : row)
  result.value = { ...result.value, pinned }
  remember(result.value)
}

async function importFile(event) {
  const [file] = event.target.files ?? []
  event.target.value = ''
  if (!file) return
  message.value = error.value = ''
  try {
    if (file.size > 2_000_000) throw new Error('file too large')
    const entries = importMarketBackup(JSON.parse(await file.text()))
    if (!entries.length) throw new Error('empty backup')
    history.value = mergeMarketHistory(entries, history.value)
    const first = entries[0]
    openEntry(history.value.find(entry => cardKey(entry.card) === cardKey(first.card)) ?? first)
    persist()
    message.value = t('cp.imported', { n: new Set(entries.map(entry => cardKey(entry.card))).size })
  } catch { error.value = 'cp.importFailed' }
}
watch(() => route.query.name, value => { if (typeof value === 'string') form.name = safeCard({ name: value }).name })
onBeforeUnmount(() => {
  ratesController?.abort()
  clearInterval(retryTimer)
  controller?.abort()
  photoController?.abort()
})
</script>

<template>
  <form class="card space-y-4 p-4 sm:p-5" @submit.prevent="runSearch()">
    <div class="flex flex-wrap items-start justify-between gap-3">
      <div>
        <h2 class="flex items-center gap-2 font-bold"><Icon name="search" :size="19" class="text-primary" />{{ t('cp.panelTitle') }}</h2>
        <p class="mt-1 text-sm text-muted">{{ t('cp.panelSub') }}</p>
      </div>
      <div v-if="!props.initialCard" class="inline-flex flex-wrap gap-1 rounded-xl bg-secondary p-1">
        <button v-for="option in ['single', 'batch']" :key="option" type="button" class="btn !min-h-8 !px-2.5 text-xs"
          :class="mode === option ? 'btn-primary' : '!border-transparent !bg-transparent'" :aria-pressed="mode === option"
          :disabled="busy || photoBusy" @click="mode = option; message = ''; error = ''">{{ t('cp.' + option) }}</button>
      </div>
    </div>
    <div v-if="mode === 'single' && !isSealed && !props.initialCard" class="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-dashed border-line bg-bg p-3">
      <div class="min-w-0 flex-1">
        <p class="text-sm font-semibold">{{ t('cp.photoTitle') }}</p>
        <p class="mt-1 text-xs text-muted">{{ t('cp.photoPrivacy') }}</p>
      </div>
      <button type="button" :disabled="photoBusy || busy || retryIn.photo > 0" class="btn gap-2" @click="photoInput?.click()"><Icon name="camera" :size="16" />{{ t(photoBusy ? 'state.loading' : 'cp.photoUpload') }}</button>
      <button v-if="props.receiving" type="button" :disabled="photoBusy || busy || retryIn.photo > 0" class="btn btn-primary gap-2" @click="cameraOpen = true">
        <Icon name="camera" :size="16" />{{ t('cp.cameraTitle') }}
      </button>
      <input ref="photoInput" type="file" accept="image/*" class="hidden" @change="selectPhoto">
    </div>
    <fieldset :disabled="busy || photoBusy" class="min-w-0 space-y-3">
    <div class="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
      <label v-if="mode === 'single'" class="block text-sm font-semibold">
        {{ t('cd.productType') }}
        <select v-model="form.kind" :class="inputClass" :disabled="Boolean(props.initialCard)">
          <option v-for="(label, kind) in kindLabels" :key="kind" :value="kind">{{ t(label) }}</option>
        </select>
      </label>
      <label class="block text-sm font-semibold">
        {{ t('cp.game') }}
        <select v-model="form.game" :class="inputClass" :disabled="Boolean(props.initialCard?.game)">
          <option :disabled="!isSealed" value="">{{ t('cp.pickGame') }}</option>
          <option v-for="game in Object.keys(GAMES)" :key="game" :value="game">{{ game === 'Other' ? t('is.other') : game }}</option>
        </select>
      </label>
      <label v-for="field in fields" :key="field" class="block text-sm font-semibold" :class="field === 'name' ? 'lg:col-span-2' : ''">
        {{ t(field === 'name' && isSealed ? 'cd.productName' : 'cp.' + field) }}<span v-if="field === 'name' && !isSealed" class="text-danger"> *</span>
        <input v-model.trim="form[field]" type="text" :required="field === 'name' && !isSealed" :readonly="Boolean(props.initialCard) && field !== 'condition'"
          :maxlength="{ name: 160, ean: 13, language: 48 }[field] ?? 40" :inputmode="field === 'ean' ? 'numeric' : undefined"
          :pattern="field === 'ean' ? '[0-9]{13}' : undefined" :placeholder="field === 'name' && !isSealed ? 'Charizard ex' : undefined" :class="inputClass">
      </label>
    </div>
    <label v-if="mode === 'batch'" class="block text-sm font-semibold">
      {{ t('cp.batchFormat') }}
      <textarea v-model="batchText" rows="4" maxlength="1500" class="mt-1 w-full rounded-xl border border-line bg-surface px-3 py-2 text-sm" placeholder="Charizard ex | 066/108 | SV3 | Japanese"></textarea>
    </label>
    <div v-if="mode === 'single' && !isSealed && !props.initialCard" class="flex flex-wrap items-center gap-1.5 text-xs">
      <span class="text-muted">{{ t('cp.samples') }}</span>
      <button v-for="sample in samples" :key="sample.name" type="button" class="rounded-lg bg-secondary px-2.5 py-1.5 font-medium text-primary" @click="pickSample(sample)">{{ sample.name }} {{ sample.number || sample.setCode }}</button>
    </div>
    </fieldset>
    <div class="flex flex-wrap items-center gap-2 border-t border-line pt-3">
      <button v-if="mode === 'single'" type="submit" :disabled="busy || photoBusy || retryIn.search > 0 || !canSearch" class="btn btn-primary gap-2"><Icon name="search" :size="16" />{{ t(busy ? 'state.loading' : 'cp.find') }}</button>
      <button v-else type="button" :disabled="busy || photoBusy || retryIn.search > 0 || !form.game || !batchText.trim()" class="btn btn-primary gap-2" @click="runBatch"><Icon name="search" :size="16" />{{ t(busy ? 'state.loading' : 'cp.findBatch') }}</button>
      <button v-if="mode === 'single' && !isSealed && (form.number || form.setCode || form.rarity || form.condition)" type="button"
        :disabled="busy || photoBusy || retryIn.search > 0 || !canSearch" class="btn gap-2" @click="runSearch({ nameOnly: true })">
        <Icon name="search" :size="16" />{{ t('cp.findByName') }}
      </button>
      <template v-if="mode === 'single' && (form.name.trim() || (isSealed && form.ean.trim()))">
        <a :href="externalLinks.web" target="_blank" rel="noopener noreferrer" class="btn">{{ t('cp.openWebSearch') }} ↗</a>
        <a v-if="externalLinks.pikaqian" :href="externalLinks.pikaqian" target="_blank" rel="noopener noreferrer" class="btn">PikaQian ↗</a>
      </template>
      <button v-if="mode === 'single' && !props.initialCard" type="button" :disabled="busy || photoBusy" class="btn" @click="clearSearch">{{ t('action.clear') }}</button>
      <button v-if="!props.initialCard" type="button" :disabled="busy || photoBusy" class="btn ml-auto" @click="fileInput?.click()">{{ t('cp.import') }}</button>
      <input ref="fileInput" type="file" accept=".json,application/json" class="hidden" @change="importFile">
    </div>
    <p v-if="busy" role="status" class="text-sm text-muted">{{ t('cp.searching') }}</p>
    <p v-if="message" role="status" class="text-sm text-ink/80">{{ message.startsWith('cp.') ? t(message) : message }}</p>
    <p v-if="error" role="alert" class="text-sm text-danger">{{ t(error) }}</p>
    <p v-if="retryIn.search" class="text-sm text-muted">{{ t('cp.retryIn', { n: retryIn.search }) }}</p>
    <p v-if="retryIn.photo && mode === 'single'" class="text-sm text-muted">{{ t('cp.photoRetryIn', { n: retryIn.photo }) }}</p>
  </form>

  <section v-if="mode === 'batch' && batchResults.length" class="card space-y-2 p-4 sm:p-5">
    <h2 class="font-bold">{{ t('cp.batchResults') }}</h2>
    <ul class="divide-y divide-line">
      <li v-for="item in batchResults" :key="cardKey(item.entry.card)" class="flex flex-wrap items-center justify-between gap-2 py-2">
        <div>
          <p class="font-semibold">{{ item.entry.card.name }} <span class="text-sm font-normal text-muted">{{ item.entry.card.number }}</span></p>
          <p class="text-xs text-muted">{{ t(item.status) }}</p>
        </div>
        <button type="button" class="btn !min-h-8" :disabled="busy" @click="openEntry(item.entry)">{{ t('action.detail') }}</button>
      </li>
    </ul>
  </section>

  <section v-if="!result && mode === 'single'" class="rounded-2xl border border-dashed border-line bg-bg px-5 py-7 text-center">
    <Icon name="chart" :size="23" class="mx-auto mb-2 text-primary" />
    <h2 class="font-semibold">{{ t('cp.readyTitle') }}</h2>
    <p class="mx-auto mt-1 max-w-lg text-sm text-muted">{{ t(isSealed ? 'cp.sealedSearchHint' : 'cp.readyHint') }}</p>
  </section>

  <section v-if="result" class="card divide-y divide-line overflow-hidden">
    <header class="flex items-start gap-4 p-4 sm:gap-4 sm:p-5">
      <div class="grid aspect-[5/7] w-20 shrink-0 place-items-center overflow-hidden rounded-xl border border-line bg-secondary text-muted sm:w-28">
        <img v-if="resultPhoto" :src="resultPhoto" :alt="result.card.name" class="h-full w-full object-contain">
        <Icon v-else name="cards" :size="28" aria-hidden="true" />
      </div>
      <div class="min-w-0 flex-1 space-y-3">
        <div class="flex flex-wrap items-start justify-between gap-3">
          <div class="min-w-0">
            <h2 class="break-words text-xl font-bold sm:text-2xl">{{ result.card.name || result.card.ean }}</h2>
            <p v-if="result.card.game" class="mt-1 text-sm text-muted">{{ result.card.game }}</p>
          </div>
          <div class="flex flex-wrap gap-2">
            <button type="button" class="btn !min-h-8 text-xs" :aria-pressed="result.pinned" @click="togglePin">{{ t(result.pinned ? 'cp.unpin' : 'cp.pin') }}</button>
            <button type="button" class="btn !min-h-8 text-xs" :disabled="busy || photoBusy || retryIn.search > 0 || (result.card.kind === 'single' && !result.card.game)" @click="refreshResult">{{ t('cp.refreshResult') }}</button>
            <button v-if="result.canSearchDeeper && !result.expanded" type="button" class="btn !min-h-8 text-xs"
              aria-describedby="card-deep-cost" :disabled="busy || photoBusy || retryIn.search > 0 || (result.card.kind === 'single' && !result.card.game)"
              @click="expandResult">{{ t('cp.deepSearch') }}</button>
            <button type="button" class="btn !min-h-8 text-xs" @click="copyResult">{{ t('cp.copyResult') }}</button>
          </div>
        </div>
        <p v-if="result.canSearchDeeper && !result.expanded" id="card-deep-cost" class="text-xs text-muted">{{ t('cp.deepCost') }}</p>
        <p v-else-if="result.expanded" class="text-xs text-muted">{{ t('cp.deepDone') }}</p>
        <p v-if="copyNotice" class="text-xs text-muted" role="status">{{ t(copyNotice) }}</p>
        <dl class="flex flex-wrap gap-x-5 gap-y-1 text-sm">
          <div v-if="result.card.number" class="flex gap-2"><dt class="text-muted">{{ t('cp.number') }}</dt><dd class="font-semibold">{{ result.card.number }}</dd></div>
          <div v-if="result.card.setCode" class="flex gap-2"><dt class="text-muted">{{ t('cp.setCode') }}</dt><dd class="font-semibold">{{ result.card.setCode }}</dd></div>
          <div v-if="result.card.name && result.card.ean" class="flex gap-2"><dt class="text-muted">{{ t('cp.ean') }}</dt><dd class="font-semibold">{{ result.card.ean }}</dd></div>
        </dl>
        <div class="flex flex-wrap gap-1.5">
          <span v-if="result.card.kind !== 'single'" class="rounded-full border border-line bg-secondary px-2.5 py-1 text-xs">{{ t(kindLabels[result.card.kind]) }}</span>
          <span v-for="field in ['rarity', 'language', 'condition'].filter(key => result.card[key])" :key="field" class="rounded-full border border-line bg-secondary px-2.5 py-1 text-xs">{{ result.card[field] }}</span>
        </div>
        <div v-if="result.savedAt || needsRates" class="flex flex-wrap items-center justify-between gap-2 border-t border-line pt-2 text-xs text-muted">
          <p v-if="result.savedAt">{{ t(result.imported ? 'cp.backupPrice' : 'cp.priceDate') }} · {{ displayDate(result.savedAt) }}</p>
          <p v-if="exchangeRates.length && needsRates" class="flex flex-wrap gap-x-2">
            <a href="https://frankfurter.dev/" target="_blank" rel="noopener noreferrer" class="underline underline-offset-2">ECB / Frankfurter</a>
            <span v-for="rate in exchangeRates" :key="rate.currency">
              {{ rate.currency === 'JPY' ? 100 : 1 }} {{ rate.currency }} = {{ displayPrice(rate.thb * (rate.currency === 'JPY' ? 100 : 1), 'THB') }} ({{ rate.date }})
            </span>
          </p>
        </div>
      </div>
    </header>
    <div class="space-y-3 p-4 sm:p-5">
      <div class="flex flex-wrap items-center justify-between gap-2">
        <h3 class="text-sm font-semibold">{{ t('cp.compareMarkets', { n: marketRows.length }) }}</h3>
        <button v-if="marketRows.length < MAX_MARKET_OFFERS" type="button" class="btn !min-h-8 text-xs" :disabled="busy" @click="editManual()">{{ t('cp.addPrice') }}</button>
      </div>
      <p v-if="!marketRows.length && !busy && !message" class="text-sm text-muted">{{ t('cp.noQuote') }}</p>
      <ul v-if="marketRows.length" class="divide-y divide-line rounded-xl border border-line">
        <li v-for="row in marketRows" :key="row.source" class="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-4 gap-y-2 px-3 py-3 sm:grid-cols-[minmax(0,1fr)_auto_auto] sm:px-4">
          <div class="min-w-0">
            <div class="flex flex-wrap items-center gap-2">
              <span class="break-all font-semibold">{{ row.label }}</span>
              <span v-if="row.domain" class="break-all text-xs text-muted">{{ row.domain }}</span>
              <span v-if="row.offer?.manual" class="rounded-full bg-secondary px-2 py-0.5 text-xs text-muted">{{ t('cp.manual') }}</span>
              <span v-if="row.offer?.kind === 'auctionBid'" class="rounded-full bg-secondary px-2 py-0.5 text-xs text-muted">{{ t('cp.auctionBid') }}</span>
            </div>
            <p v-if="row.offer?.notes" class="mt-1 break-words text-xs text-muted">{{ row.offer.kind === 'auctionBid' ? t('cp.auctionEnd', { date: row.offer.notes }) : row.offer.notes }}</p>
          </div>
          <div class="text-right">
            <p class="font-bold tabular-nums">{{ row.baht === null ? displayPrice(row.offer.price, row.offer.currency) : (row.offer.currency === 'THB' ? '' : '≈ ') + displayPrice(row.baht, 'THB') }}</p>
            <p v-if="row.offer && row.offer.currency !== 'THB' && row.baht !== null" class="text-xs tabular-nums text-muted">{{ displayPrice(row.offer.price, row.offer.currency) }}</p>
          </div>
          <div class="col-span-2 flex flex-wrap gap-2 sm:col-span-1">
            <button type="button" class="btn !min-h-8 !px-2 text-xs" :disabled="busy" :aria-label="t('cp.enterPrice') + ' ' + row.label" @click="editManual(row)">{{ t('cp.enterPrice') }}</button>
            <a v-if="row.link" :href="row.link" target="_blank" rel="noopener noreferrer" class="btn !min-h-8 !px-2 text-xs" :aria-label="t('cp.openMarket') + ' ' + row.label">{{ t('cp.openMarket') }} ↗</a>
          </div>
        </li>
      </ul>
      <form v-if="manual.open" class="flex flex-wrap items-end gap-2 rounded-xl border border-line p-3" @submit.prevent="saveManual">
      <label v-if="!manual.source" class="min-w-44 flex-1 text-sm font-semibold">
        {{ t('cp.sourceUrl') }}
        <input v-model.trim="manual.url" type="url" required maxlength="2048" placeholder="https://" :class="inputClass">
      </label>
      <label class="min-w-24 flex-1 text-sm font-semibold">
        {{ t('cp.offerPrice') }}
        <input v-model.number="manual.price" type="number" min="0.01" max="100000000" step="0.01" required :class="inputClass">
      </label>
      <label class="text-sm font-semibold">
        {{ t('cp.currency') }}
        <select v-model="manual.currency" :class="inputClass"><option v-for="value in CURRENCIES" :key="value">{{ value }}</option></select>
      </label>
      <button type="submit" class="btn btn-primary">{{ t('form.save') }}</button>
      <button type="button" class="btn" @click="manual.open = false">{{ t('action.cancel') }}</button>
      </form>
    </div>
    <div v-if="marketRows.length" class="space-y-3 p-4 sm:p-5">
      <dl class="grid grid-cols-2 gap-2 lg:grid-cols-4">
        <div class="rounded-xl border border-primary/30 bg-primary/5 p-3">
          <dt class="text-xs text-muted">{{ t('cp.thaiAverage') }}</dt>
          <dd class="mt-1 text-lg font-bold tabular-nums">{{ thaiAverage ? displayPrice(thaiAverage.price, 'THB') : '—' }}</dd>
          <dd v-if="thaiAverage" class="text-xs text-muted">{{ t('cp.thaiSourceCount', { n: thaiAverage.count }) }}</dd>
        </div>
        <div class="rounded-xl border border-line bg-secondary p-3">
          <dt class="text-xs text-muted">{{ t('cp.overallAverage') }}</dt>
          <dd class="mt-1 text-lg font-bold tabular-nums">{{ summary ? displayPrice(summary.average, 'THB') : '—' }}</dd>
          <dd v-if="summary" class="text-xs text-muted">{{ t('cp.thaiSourceCount', { n: summary.count }) }}</dd>
        </div>
        <div class="rounded-xl border border-line bg-secondary p-3">
          <dt class="text-xs text-muted">{{ t('cp.median') }}</dt>
          <dd class="mt-1 text-lg font-bold tabular-nums">{{ summary ? displayPrice(summary.median, 'THB') : '—' }}</dd>
        </div>
        <div class="rounded-xl border border-line bg-secondary p-3">
          <dt class="text-xs text-muted">{{ t('cp.priceRange') }}</dt>
          <dd class="mt-1 text-lg font-bold tabular-nums">{{ summary ? displayPrice(summary.low, 'THB') + ' – ' + displayPrice(summary.high, 'THB') : '—' }}</dd>
        </div>
      </dl>
      <div v-if="summary" class="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-line bg-secondary p-4">
        <div>
          <h3 class="text-sm font-semibold">{{ t('cp.recommended') }}</h3>
          <p class="text-2xl font-bold tabular-nums text-success">{{ displayPrice(summary.recommended, 'THB') }}</p>
          <p class="text-xs text-muted">{{ t(thaiAverage ? 'cp.recommendedThaiBasis' : 'cp.recommendedOverallBasis') }}</p>
        </div>
        <div class="rounded-xl border border-line bg-surface px-3 py-2">
          <p class="text-xs text-muted">{{ t('cp.quickSale') }}</p>
          <p class="font-bold tabular-nums">{{ displayPrice(summary.quickLow, 'THB') }} – {{ displayPrice(summary.quickHigh, 'THB') }}</p>
        </div>
        <button v-if="props.receiving && props.initialCard" type="button" class="btn btn-primary" :disabled="busy"
          @click="applyToReceiving(recommendedBaht)">{{ t('cp.useRoundedRecommendation', { price: displayPrice(recommendedBaht, 'THB') }) }}</button>
      </div>
      <p class="text-xs text-muted">{{ t('cp.disclaimer') }}</p>
      <div v-if="props.receiving && props.initialCard" class="flex flex-wrap gap-2">
        <button v-if="result.offers.length" type="button" class="btn" :disabled="busy" @click="applyToReceiving()">{{ t('cp.keepAssessment') }}</button>
      </div>
      <div v-else-if="props.receiving" class="flex flex-wrap gap-2">
        <button type="button" class="btn btn-primary" :disabled="busy" @click="applyToReceiving()">{{ t('cp.applyCard') }}</button>
        <button v-if="thaiAverage" type="button" class="btn" :disabled="busy" @click="applyToReceiving(thaiAverage.price)">{{ t('cp.applyAverage') }}</button>
      </div>
    </div>
  </section>

  <section v-if="!props.initialCard" class="card space-y-3 p-4 sm:p-5">
    <div class="flex flex-wrap items-center justify-between gap-2">
      <h2 class="text-lg font-bold">{{ t('cp.history') }}</h2>
      <label class="flex items-center gap-2 text-sm"><input v-model="pinnedOnly" type="checkbox" class="accent-primary">{{ t('cp.pinnedOnly') }}</label>
    </div>
    <p v-if="!shownHistory.length" class="text-sm text-muted">{{ t('cp.emptyHistory') }}</p>
    <ul v-else class="max-h-72 divide-y divide-line overflow-y-auto">
      <li v-for="entry in shownHistory" :key="cardKey(entry.card)">
        <button type="button" class="flex w-full items-center justify-between gap-2 rounded-lg p-2 text-left hover:bg-secondary" @click="openEntry(entry)">
          <span class="min-w-0 break-words text-sm font-medium">{{ entry.card.name || entry.card.ean }}<span v-if="entry.card.kind !== 'single' || entry.card.number" class="text-muted"> · {{ entry.card.kind === 'single' ? entry.card.number : t(kindLabels[entry.card.kind]) }}</span></span>
          <span class="shrink-0 text-xs text-muted">{{ displayDate(entry.savedAt) }}</span>
        </button>
      </li>
    </ul>
  </section>
  <CameraScanner v-if="cameraOpen" mode="photo" @photo="identifyPhoto" @close="cameraOpen = false" />
</template>
