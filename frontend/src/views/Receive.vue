<script setup>
import { movementName } from '@/utils/lang.js'
import { computed, nextTick, onBeforeUnmount, onMounted, reactive, ref, watch } from 'vue'
import { api } from '@/api'
import { t } from '@/i18n'
import { search } from '@/stores/search.js'
import { baht, fmtDateTime, num, today } from '@/utils/format.js'
import CameraScanner from '@/components/CameraScanner.vue'
import Cover from '@/components/Cover.vue'
import Icon from '@/components/Icon.vue'
import StatusBadge from '@/components/StatusBadge.vue'

const ISBN_RE = /^([0-9]{13}|[0-9]{9}[0-9X])$/ // same rule as the books table
const MAX_QTY = 9999
const LANGS = [['jp', '日本語', 'ja'], ['en', 'English', 'en'], ['th', 'ไทย', 'th']]
const INP = 'h-11 w-full rounded-xl border border-line bg-surface px-3 text-sm font-medium focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary/30'
const SMALL = 'h-10 rounded-lg border border-line bg-surface px-2 text-sm font-semibold focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary/30'
const BARS = [30, 38, 43, 52, 58, 64, 73, 80, 86, 95, 101, 110, 116, 124, 131, 140, 147, 155, 163, 171, 178, 186]

const normIsbn = (s) => s.replace(/[\s-]/g, '').toUpperCase()
const bookName = (title, volume) => title + (volume != null && volume !== '' ? ` · ${t('book.volume')} ${volume}` : '')
const pick = (o, k) => o[k + '_en'] || o[k + '_th'] || o[k + '_jp'] || ''

const cart = ref([]) // { isbn, title, volume, cover_url, qty, cost, price, oldPrice, stock, locationId, newBook }
const cur = ref(null) // entry being filled: { status: 'loading' | 'ready', isbn, found, book?, draft? }
const busy = ref(false)
const locations = ref([])
const series = ref([])
const msg = reactive({ text: '', tone: 'ok' })
const result = ref(null)
const lastLines = ref([])
const camera = ref(false)
const entryEl = ref(null)

const form = reactive({ qty: 1, cost: '', price: '', shelf: '', series: '', publisher: '', volume: '', cover_url: '', title_jp: '', title_en: '', title_th: '', author_jp: '', author_en: '', author_th: '' })
const formError = ref('')
const hint = ref('')
const researching = ref(false)

const active = computed(() => !!(cur.value || cart.value.length))
const say = (text = '', tone = 'ok') => { msg.text = text; msg.tone = tone }
const shelfCode = (id) => locations.value.find((x) => String(x.id) === String(id))?.code ?? ''
const msgClass = computed(() => ({ ok: 'bg-success/15 text-success', warn: 'bg-warning/15 text-warning', err: 'bg-danger-soft text-danger' }[msg.tone]))

const totals = computed(() => ({
  titles: cart.value.length,
  units: cart.value.reduce((s, i) => s + i.qty, 0),
  cost: cart.value.reduce((s, i) => s + i.qty * i.cost, 0),
  fresh: cart.value.filter((i) => i.newBook).length,
  repriced: cart.value.filter((i) => i.oldPrice != null && i.price !== i.oldPrice).length,
}))

// ---------- lookup / entry form ----------
let lookupCtrl = null
async function scan(raw) {
  const isbn = normIsbn(raw)
  if (!isbn) return
  if (!ISBN_RE.test(isbn)) return say(t('rc.invalid'), 'err')
  say(); result.value = null
  const existing = cart.value.find((i) => i.isbn === isbn)
  if (existing) { // same book scanned again: one more copy
    existing.qty = Math.min(MAX_QTY, existing.qty + 1)
    return say(t('rc.addedAgain', { name: bookName(existing.title, existing.volume), n: existing.qty }), 'ok')
  }
  lookupCtrl?.abort()
  lookupCtrl = new AbortController()
  cur.value = { status: 'loading', isbn }
  try {
    const r = await api.lookupIsbn(isbn, lookupCtrl.signal)
    const isOld = !!r.found, b = r.book, d = r.draft ?? {}
    Object.assign(form, {
      qty: 1, cost: '', price: isOld && b.price ? b.price : '', shelf: isOld ? (b.location_id ?? '') : '', series: '',
      publisher: d.publisher ?? '', volume: d.volume_label ?? '', cover_url: d.cover_url ?? '',
      title_jp: d.title_jp ?? '', title_en: d.title_en ?? '', title_th: d.title_th ?? '',
      author_jp: d.author_jp ?? '', author_en: d.author_en ?? '', author_th: d.author_th ?? '',
    })
    formError.value = ''
    hint.value = ''
    cur.value = { status: 'ready', isbn, found: isOld, book: b, draft: d }
    await nextTick()
    entryEl.value?.querySelector('[name=cost]')?.focus()
    entryEl.value?.scrollIntoView({ block: 'nearest', behavior: 'smooth' })
  } catch (e) {
    if (e.name === 'AbortError') return
    cur.value = null
    say(t('state.errorBody'), 'err')
  }
}

// the AI guessed wrong: search again (with the web), optionally with a title the user types
async function searchAgain() {
  if (researching.value || !cur.value || cur.value.found) return
  researching.value = true
  formError.value = ''
  try {
    const d = (await api.lookupIsbn(cur.value.isbn, undefined, { hint: hint.value.trim() })).draft ?? {}
    for (const k of ['title', 'author']) for (const [l] of LANGS) form[`${k}_${l}`] = d[`${k}_${l}`] ?? ''
    Object.assign(form, { publisher: d.publisher ?? '', volume: d.volume_label ?? form.volume, cover_url: d.cover_url || form.cover_url })
    cur.value = { ...cur.value, draft: d }
    if (!d.source || d.source === 'manual') formError.value = t('rc.againNone')
  } catch { formError.value = t('state.errorBody') } finally { researching.value = false }
}

// picked an existing series: copy names, author, publisher so they are spelled exactly as before
function onSeries() {
  const s = series.value.find((x) => x.label === form.series)
  if (!s) return
  for (const k of ['title', 'author']) for (const [l] of LANGS) form[`${k}_${l}`] = s[`${k}_${l}`] ?? ''
  form.publisher = s.publisher ?? ''
}

function addToCart() {
  const fail = (m) => { formError.value = m }
  const qty = Math.floor(+form.qty), cost = parseFloat(form.cost), price = parseFloat(form.price)
  const isOld = cur.value.found, b = cur.value.book
  if (!isOld && !form.title_jp.trim() && !form.title_en.trim() && !form.title_th.trim()) return fail(t('rc.titleRequired'))
  if (!isOld && form.cover_url.trim() && !/^https?:\/\/\S+$/i.test(form.cover_url.trim())) return fail(t('rc.coverInvalid'))
  if (!(qty >= 1)) return fail(t('rc.qtyRequired'))
  if (String(form.cost).trim() === '' || !(cost >= 0) || !(price > 0)) return fail(t('rc.priceRequired'))
  let item
  if (isOld) {
    item = { isbn: cur.value.isbn, title: b.title, volume: b.volume, cover_url: b.cover_url, oldPrice: b.price ?? null, stock: b.quantity ?? 0, newBook: null }
  } else {
    const nb = {}
    for (const k of ['title', 'author']) for (const [l] of LANGS) nb[`${k}_${l}`] = form[`${k}_${l}`].trim()
    nb.publisher = form.publisher.trim(); nb.volume_label = String(form.volume).trim(); nb.cover_url = form.cover_url.trim() || null
    item = { isbn: cur.value.isbn, title: pick(nb, 'title'), volume: nb.volume_label, cover_url: nb.cover_url, oldPrice: null, stock: 0, newBook: nb }
  }
  Object.assign(item, { qty, cost, price, locationId: String(form.shelf ?? '') })
  cart.value.unshift(item)
  cur.value = null
  result.value = null
  say(t('rc.addedCart', { name: bookName(item.title, item.volume), n: qty }), 'ok')
}
const stepForm = (d) => { form.qty = Math.min(MAX_QTY, Math.max(1, (+form.qty || 1) + d)) }

// ---------- cart ----------
const step = (it, d) => { it.qty = Math.min(MAX_QTY, Math.max(1, it.qty + d)) }
function onCartInput(it, field, e) { // edit in place; invalid values are fixed on "change"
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
    const r = await api.receiveBatch({ items: cart.value.map((i) => ({ isbn: i.isbn, quantity: i.qty, cost_price: i.cost, sell_price: i.price, location_id: i.locationId || null, new_book: i.newBook })) })
    lastLines.value = cart.value.map((i) => ({ isbn: i.isbn, title: bookName(i.title, i.volume), qty: i.qty, shelf: shelfCode(i.locationId) }))
    cart.value = []
    result.value = r
    loadRecent()
  } catch { say(t('form.saveError'), 'err') } finally { busy.value = false }
}

// Simple text labels (shelf, title, ISBN) printed through the browser print dialog.
function printStickers() {
  document.body.classList.add('print-stickers')
  const done = () => { document.body.classList.remove('print-stickers'); window.removeEventListener('afterprint', done) }
  window.addEventListener('afterprint', done)
  window.print()
}

// ---------- search results (header search box) ----------
const found = ref([])
const foundState = ref('idle') // idle | loading | ok
let searchTimer = null, searchCtrl = null
function runSearch() {
  clearTimeout(searchTimer); searchCtrl?.abort()
  const q = search.value
  if (!q) { found.value = []; foundState.value = 'idle'; return }
  foundState.value = 'loading'
  searchTimer = setTimeout(() => {
    searchCtrl = new AbortController()
    api.list('books', { search: q, sort: 'title', page: 1, limit: 6 }, searchCtrl.signal)
      .then((r) => { found.value = (r.items ?? []).filter((b) => b.isbn); foundState.value = 'ok' })
      .catch((e) => { if (e.name !== 'AbortError') { found.value = []; foundState.value = 'ok' } })
  }, 250)
}
watch(search, runSearch)
function choose(b) { search.value = ''; scan(b.isbn) }

// ---------- recent receipts today ----------
const recent = reactive({ status: 'loading', rows: [] })
let recentCtrl = null
function loadRecent() {
  recentCtrl?.abort(); recentCtrl = new AbortController()
  recent.status = 'loading'
  api.listMovements({ from: today(), to: today(), activity: 'receive', item_type: 'books', page: 1, limit: 5 }, recentCtrl.signal)
    .then((r) => { recent.rows = r.items ?? []; recent.status = 'ok' })
    .catch((e) => { if (e.name !== 'AbortError') { recent.rows = []; recent.status = 'ok' } })
}

// ---------- scanner keyboard / search box ----------
// Barcode scanners type the digits and press Enter. Capture that when no field is focused;
// typing an ISBN into the top search box and pressing Enter works too.
let buf = '', lastKey = 0
const onKey = (e) => {
  if (e.ctrlKey || e.metaKey || e.altKey || /^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName) || e.target.isContentEditable) return
  const now = Date.now()
  if (now - lastKey > 300) buf = ''
  lastKey = now
  if (e.key === 'Enter') { const v = buf; buf = ''; if (v) scan(v) }
  else if (/^[0-9xX]$/.test(e.key)) buf += e.key
}
const searchEl = () => document.getElementById('search')
const onSearchKey = (e) => {
  if (e.key !== 'Enter') return
  const isbn = normIsbn(e.target.value)
  if (ISBN_RE.test(isbn)) { search.value = ''; scan(isbn) }
}

const ctrls = []
onMounted(() => {
  document.addEventListener('keydown', onKey)
  searchEl()?.addEventListener('keydown', onSearchKey)
  loadRecent()
  const c1 = new AbortController(), c2 = new AbortController()
  ctrls.push(c1, c2)
  api.listLocations({ limit: 100, sort: 'code' }, c1.signal).then((r) => { locations.value = (r.items ?? []).filter((l) => l.status !== 'inactive') }).catch(() => {}) // shelf is optional
  api.listSeries(c2.signal).then((r) => { series.value = r ?? [] }).catch(() => {})
  if (search.value) runSearch()
})
onBeforeUnmount(() => {
  clearTimeout(searchTimer)
  for (const c of [lookupCtrl, searchCtrl, recentCtrl, ...ctrls]) c?.abort()
  document.removeEventListener('keydown', onKey)
  searchEl()?.removeEventListener('keydown', onSearchKey)
})
</script>

<template>
  <div>
    <h1 class="flex items-center gap-2 text-2xl font-bold"><Icon name="scan" :size="28" />{{ t('nav.receive') }}</h1>
    <p class="mt-1 text-sm text-ink/70">{{ t('rc.subtitle') }}</p>
  </div>
  <p v-if="msg.text" role="status" aria-live="polite" class="rounded-xl px-4 py-3 text-sm font-medium" :class="msgClass">{{ msg.text }}</p>

  <div v-if="result" class="card space-y-3 border-2 border-success/40 p-5" role="status">
    <p class="flex items-start gap-2 font-semibold text-success"><Icon name="check" :size="20" class="mt-0.5 shrink-0" :sw="2.5" /><span>{{ t('rc.done', { no: result.receipt_no, titles: result.titles, units: result.units, cost: baht(result.total_cost) }) }}</span></p>
    <p class="text-sm text-ink/70">{{ t('rc.doneDetail', { n: result.new_books ?? 0, p: result.price_changes ?? 0 }) }}</p>
    <p class="text-sm font-medium">{{ t('rc.stickerAsk') }}</p>
    <div class="flex flex-wrap gap-2">
      <button type="button" class="btn btn-primary" @click="printStickers"><Icon name="download" :size="16" />{{ t('rc.printStickers') }}</button>
      <button type="button" class="btn" @click="result = null">{{ t('rc.printLater') }}</button>
    </div>
  </div>

  <!-- hero (idle) / compact bar (working) -->
  <div v-if="active" class="card flex flex-wrap items-center gap-3 px-5 py-3">
    <span class="text-primary"><Icon name="scan" :size="24" /></span>
    <p class="min-w-0 flex-1 text-sm font-semibold">{{ t('rc.compactTitle') }}</p>
    <button type="button" class="btn !min-h-10 !px-4 !text-[13px]" @click="camera = true"><Icon name="camera" :size="16" />{{ t('cam.btn') }}</button>
    <button type="button" class="btn !min-h-10 !px-4 !text-[13px]" @click="searchEl()?.focus()"><Icon name="search" :size="16" />{{ t('rc.searchBtn') }}</button>
  </div>
  <section v-else class="card relative overflow-hidden border border-primary/40 px-6 py-10 text-center shadow-[0_0_40px_-12px] shadow-primary/50 sm:py-12" style="background-image:radial-gradient(ellipse at 50% 0%,color-mix(in srgb,var(--color-primary) 18%,transparent),transparent 70%)">
    <span class="pointer-events-none absolute left-6 top-1/2 hidden -translate-y-1/2 text-primary/50 md:block" aria-hidden="true"><Icon name="scan" :size="112" :sw="1.2" /></span>
    <span class="pointer-events-none absolute right-6 top-1/2 hidden -translate-y-1/2 text-primary/30 md:block" aria-hidden="true"><Icon name="layers" :size="112" :sw="1.2" /></span>
    <div class="relative mx-auto max-w-md">
      <button type="button" :aria-label="t('cam.open')" class="group mx-auto block rounded-2xl p-3 transition-colors hover:bg-primary/10 focus-visible:outline-2 focus-visible:outline-primary" @click="camera = true">
        <!-- barcode inside four corner brackets, with a scan line -->
        <svg viewBox="0 0 220 110" class="mx-auto h-24 w-48 text-primary" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="5" stroke-linecap="round">
          <path d="M6 30V12a6 6 0 016-6h22M186 6h22a6 6 0 016 6v18M214 80v18a6 6 0 01-6 6h-22M34 104H12a6 6 0 01-6-6V80" />
          <g opacity=".85"><path v-for="(x, i) in BARS" :key="x" :d="`M${x} 24V86`" :stroke-width="i % 3 === 0 ? 6 : 4" /></g>
          <path class="scan-line" d="M22 55H198" stroke-width="3" opacity=".7" />
        </svg>
      </button>
      <button type="button" class="mt-1 inline-flex items-center gap-1.5 text-xs font-semibold text-primary hover:underline" @click="camera = true"><Icon name="camera" :size="14" />{{ t('cam.open') }}</button>
      <h2 class="mt-3 text-2xl font-bold">{{ t('rc.heroTitle') }}</h2>
      <p class="mt-1 text-sm text-ink/70">{{ t('rc.heroSub') }}</p>
      <div class="my-5 flex items-center gap-3 text-sm text-ink/60"><span class="h-px flex-1 bg-line"></span>{{ t('rc.or') }}<span class="h-px flex-1 bg-line"></span></div>
      <button type="button" class="btn !min-h-12 gap-3 px-10 text-base" @click="searchEl()?.focus()"><Icon name="search" :size="20" />{{ t('rc.searchBtn') }}</button>
    </div>
  </section>

  <div v-if="active" class="grid items-start gap-6 lg:grid-cols-3">
    <div class="space-y-4 lg:col-span-2">
      <!-- the book that was just scanned -->
      <div v-if="cur?.status === 'loading'" role="status" class="card flex items-center gap-4 p-5">
        <div class="skeleton h-20 w-14"></div>
        <div class="flex-1 space-y-2"><div class="skeleton h-5 w-2/3"></div><div class="skeleton h-4 w-1/3"></div></div>
        <span class="text-sm text-ink/70">{{ t('rc.searching') }}</span>
      </div>
      <form v-else-if="cur" ref="entryEl" novalidate class="card space-y-4 border-2 border-primary/40 p-5" @submit.prevent="addToCart">
        <div v-if="cur.found" class="flex gap-4">
          <Cover :src="cur.book.cover_url" :title="cur.book.title" :volume="cur.book.volume" class="h-28 w-20 shrink-0 rounded-lg" />
          <div class="min-w-0 flex-1 space-y-1.5">
            <span class="inline-flex rounded-full bg-success px-2.5 py-1 text-xs font-semibold text-white">{{ t('rc.foundBadge') }}</span>
            <h2 class="text-lg font-bold">{{ bookName(cur.book.title, cur.book.volume) }}</h2>
            <p class="text-xs text-ink/60">ISBN {{ cur.isbn }}</p>
            <p class="flex flex-wrap items-center gap-x-4 gap-y-1 text-sm text-ink/80">
              <StatusBadge :status="cur.book.status" /><span>{{ t('book.remaining') }} {{ num(cur.book.quantity) }} {{ t('unit.books') }}</span>
              <span>{{ t('rc.curPrice') }} <b>{{ baht(cur.book.price) }}</b></span><span>{{ t('rc.curShelf') }} <b>{{ cur.book.location_code || t('rc.none') }}</b></span>
            </p>
          </div>
        </div>
        <div v-else class="flex gap-4">
          <Cover :src="form.cover_url.trim() || null" :title="pick(cur.draft, 'title') || cur.draft.title_raw" :volume="cur.draft.volume_label" class="h-28 w-20 shrink-0 rounded-lg" />
          <div class="min-w-0 flex-1 space-y-1.5">
            <span class="inline-flex rounded-full bg-primary px-2.5 py-1 text-xs font-semibold text-white">{{ t('rc.newBadge') }}</span>
            <h2 class="text-lg font-bold">{{ t('rc.newTitle') }}</h2>
            <p class="text-xs text-ink/60">ISBN {{ cur.isbn }}<template v-if="cur.draft.title_raw"> · {{ t('rc.rawTitle') }}: {{ cur.draft.title_raw }}</template></p>
            <p v-if="cur.draft.source" class="rounded-lg px-3 py-2 text-xs font-medium" :class="{ set: 'bg-success/15 text-success', ai: cur.draft.confidence === 'low' ? 'bg-danger-soft text-danger' : 'bg-warning/15 text-warning', manual: 'bg-secondary text-primary' }[cur.draft.source]">
              {{ t(cur.draft.source === 'ai' && cur.draft.confidence === 'low' ? 'rc.srcAiLow' : { set: 'rc.srcSet', ai: 'rc.srcAi', manual: 'rc.srcManual' }[cur.draft.source]) }}
            </p>
          </div>
        </div>

        <template v-if="!cur.found">
          <div class="flex flex-wrap items-end gap-2 rounded-2xl border border-line p-3">
            <label class="block min-w-52 flex-1 text-sm font-medium">{{ t('rc.againHint') }}
              <input v-model="hint" maxlength="200" :placeholder="t('rc.againPh')" :class="[INP, 'mt-1.5']" @keydown.enter.prevent="searchAgain">
            </label>
            <button type="button" class="btn !min-h-11 gap-2" :disabled="researching" @click="searchAgain"><Icon name="search" :size="16" />{{ researching ? t('rc.againBusy') : t('rc.againBtn') }}</button>
          </div>
          <label class="block text-sm font-medium">{{ t('rc.seriesPick') }}
            <input v-model="form.series" list="series-list" autocomplete="off" :placeholder="t('rc.seriesPh')" :class="[INP, 'mt-1.5']" @change="onSeries">
            <datalist id="series-list"><option v-for="s in series" :key="s.label" :value="s.label" /></datalist>
            <span class="mt-1 block text-xs font-normal text-ink/60">{{ t('rc.seriesHint') }}</span>
          </label>
          <fieldset v-for="[prefix, title, hint] in [['title', t('rc.gTitle') + ' *', t('rc.gTitleHint')], ['author', t('rc.gAuthor'), '']]" :key="prefix" class="space-y-2 rounded-2xl border border-line p-4">
            <legend class="px-2 text-sm font-bold">{{ title }}</legend>
            <p v-if="hint" class="text-xs text-ink/60">{{ hint }}</p>
            <div class="grid gap-3 sm:grid-cols-3">
              <label v-for="[k, label, lang] in LANGS" :key="k" class="block text-sm font-medium">
                <span class="flex items-center gap-1.5"><span class="rounded bg-secondary px-1.5 py-0.5 text-[10px] font-bold text-primary">{{ k.toUpperCase() }}</span>{{ label }}</span>
                <input v-model="form[`${prefix}_${k}`]" :lang="lang" maxlength="200" :class="[INP, 'mt-1.5']">
              </label>
            </div>
          </fieldset>
          <fieldset class="space-y-2 rounded-2xl border border-line p-4">
            <legend class="px-2 text-sm font-bold">{{ t('rc.gPub') }}</legend>
            <div class="grid gap-3 sm:grid-cols-3">
              <label class="block text-sm font-medium sm:col-span-2">{{ t('rc.fPublisher') }}<input v-model="form.publisher" lang="en" maxlength="120" :class="[INP, 'mt-1.5']"></label>
              <label class="block text-sm font-medium">{{ t('rc.fVolume') }}<input v-model="form.volume" maxlength="20" :class="[INP, 'mt-1.5']"></label>
            </div>
            <label class="block text-sm font-medium">{{ t('rc.fCover') }}
              <input v-model="form.cover_url" type="url" inputmode="url" placeholder="https://..." maxlength="500" :class="[INP, 'mt-1.5']">
              <span class="mt-1 block text-xs font-normal text-ink/60">{{ t('rc.fCoverHint') }}</span>
            </label>
          </fieldset>
        </template>

        <div class="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
          <div class="block text-sm font-medium">{{ t('rc.fQty') }}
            <div class="mt-1.5 flex items-center gap-1">
              <button type="button" class="btn !min-h-11 w-11 !px-0" :aria-label="t('rc.dec')" @click="stepForm(-1)"><Icon name="minus" :size="16" :sw="2.5" /></button>
              <input v-model="form.qty" name="qty" type="number" min="1" :max="MAX_QTY" :aria-label="t('rc.fQty')" :class="[INP, '!px-1 text-center font-bold']">
              <button type="button" class="btn !min-h-11 w-11 !px-0" :aria-label="t('rc.inc')" @click="stepForm(1)"><Icon name="plus" :size="16" :sw="2.5" /></button>
            </div>
          </div>
          <label class="block text-sm font-medium">{{ t('rc.fCost') }}<input v-model="form.cost" name="cost" type="number" min="0" step="0.01" inputmode="decimal" placeholder="0.00" :class="[INP, 'mt-1.5']"><span class="mt-1 block text-xs font-normal text-ink/60">{{ t('rc.fCostHint') }}</span></label>
          <label class="block text-sm font-medium">{{ t('rc.fPrice') }}<input v-model="form.price" name="price" type="number" min="0" step="0.01" inputmode="decimal" placeholder="0.00" :class="[INP, 'mt-1.5']"><span v-if="cur.found" class="mt-1 block text-xs font-normal text-ink/60">{{ t('rc.fPriceHint') }}</span></label>
          <label class="block text-sm font-medium">{{ t('rc.fShelf') }}
            <select v-model="form.shelf" name="shelf" :class="[INP, 'mt-1.5']"><option value="">{{ t('rc.shelfLater') }}</option><option v-for="l in locations" :key="l.id" :value="l.id">{{ l.code }} · {{ l.zone }}</option></select>
          </label>
        </div>
        <p v-if="formError" role="alert" class="text-sm font-medium text-danger">{{ formError }}</p>
        <div class="flex justify-end gap-2">
          <button type="button" class="btn" @click="cur = null">{{ t('action.cancel') }}</button>
          <button type="submit" class="btn btn-primary"><Icon name="plus" :size="16" :sw="2.5" />{{ t('rc.addCart') }}</button>
        </div>
      </form>

      <!-- cart rows -->
      <ul v-if="cart.length" class="space-y-3">
        <li v-for="(it, i) in cart" :key="it.isbn" class="card flex flex-wrap items-center gap-3 p-3">
          <Cover :src="it.cover_url" :title="it.title" :volume="it.volume" class="h-16 w-12 shrink-0 rounded-lg" />
          <div class="min-w-0 flex-1 basis-44">
            <h3 class="truncate font-semibold" :title="bookName(it.title, it.volume)">{{ bookName(it.title, it.volume) }}</h3>
            <p class="text-xs text-ink/60">ISBN {{ it.isbn }}</p>
            <p class="mt-1 flex flex-wrap items-center gap-2 text-xs text-ink/80">
              <span v-if="it.newBook" class="rounded-full bg-primary px-2 py-0.5 font-semibold text-white">{{ t('rc.newBadge') }}</span>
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
              <select v-model="it.locationId" :class="[SMALL, 'mt-0.5 block w-36']"><option value="">{{ t('rc.shelfLater') }}</option><option v-for="l in locations" :key="l.id" :value="String(l.id)">{{ l.code }} · {{ l.zone }}</option></select>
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
        <div class="flex justify-between gap-3"><dt class="text-ink/70">{{ t('rc.units') }}</dt><dd class="text-lg font-semibold text-success">+{{ num(totals.units) }} {{ t('unit.books') }}</dd></div>
        <div class="flex justify-between gap-3"><dt class="text-ink/70">{{ t('rc.totalCost') }}</dt><dd class="text-lg font-semibold">{{ baht(totals.cost) }}</dd></div>
        <div v-if="totals.fresh" class="flex justify-between gap-3"><dt class="text-ink/70">{{ t('rc.newBooks') }}</dt><dd class="font-semibold">{{ num(totals.fresh) }}</dd></div>
        <div v-if="totals.repriced" class="flex justify-between gap-3"><dt class="text-ink/70">{{ t('rc.priceChanges') }}</dt><dd class="font-semibold">{{ num(totals.repriced) }}</dd></div>
      </dl>
      <div class="flex flex-col gap-2 pt-1">
        <button type="button" class="btn btn-primary !min-h-12" :disabled="!cart.length || busy" @click="confirm"><Icon name="check" :size="18" :sw="2.5" />{{ busy ? t('rc.saving') : t('rc.confirm') }}</button>
        <button type="button" class="btn" :disabled="!cart.length || busy" @click="cart = []; say()">{{ t('rc.clear') }}</button>
      </div>
    </aside>
  </div>

  <!-- header search results -->
  <section v-if="search && foundState !== 'idle'" class="card p-4">
    <div v-if="foundState === 'loading'" role="status" :aria-label="t('state.loading')" class="space-y-2"><div class="skeleton h-12"></div><div class="skeleton h-12"></div></div>
    <template v-else>
      <h2 class="mb-3 text-base font-bold">{{ t('rc.searchResults') }}</h2>
      <ul v-if="found.length" class="divide-y divide-line">
        <li v-for="b in found" :key="b.id" class="flex items-center gap-3 py-2">
          <Cover :src="b.cover_url" :title="b.title" :volume="b.volume" class="h-14 w-10 shrink-0 rounded-lg" />
          <div class="min-w-0 flex-1"><p class="truncate font-semibold">{{ bookName(b.title, b.volume) }}</p><p class="text-xs text-ink/60">ISBN {{ b.isbn ?? '–' }} · {{ t('book.remaining') }} {{ num(b.quantity) }}</p></div>
          <StatusBadge :status="b.status" />
          <button type="button" class="btn btn-primary !min-h-9 !px-3 !text-[13px]" @click="choose(b)">{{ t('rc.pick') }}</button>
        </li>
      </ul>
      <p v-else class="py-6 text-center text-sm text-ink/70">{{ t('rc.noResults') }}</p>
    </template>
  </section>

  <!-- today's receipts -->
  <section class="card overflow-hidden">
    <div class="flex items-center gap-3 px-5 py-4">
      <span class="text-primary"><Icon name="history" :size="24" /></span>
      <h2 class="flex-1 text-base font-bold">{{ t('rc.recent') }}</h2>
      <RouterLink to="/movements" class="flex items-center gap-1 text-sm font-semibold text-primary hover:underline">{{ t('rc.viewAll') }}<Icon name="chevronRight" :size="16" /></RouterLink>
    </div>
    <div v-if="recent.status === 'loading'" class="space-y-2 px-5 pb-5"><div class="skeleton h-9"></div><div class="skeleton h-9"></div></div>
    <div v-else-if="recent.rows.length" class="overflow-x-auto">
      <table class="w-full min-w-[560px] text-sm">
        <thead class="bg-secondary/40"><tr><th v-for="k in ['mv.colDate', 'mv.colItem', 'mv.colQty', 'mv.colBy']" :key="k" scope="col" class="px-5 py-2.5 text-left text-sm font-semibold text-ink/80">{{ t(k) }}</th></tr></thead>
        <tbody>
          <tr v-for="m in recent.rows" :key="m.id" class="border-t border-line">
            <td class="whitespace-nowrap px-5 py-3">{{ fmtDateTime(m.at) }}</td><td class="px-5 py-3 font-medium">{{ movementName(m) }}</td>
            <td class="px-5 py-3 font-semibold text-success">{{ m.quantity != null ? '+' + num(m.quantity) : '–' }}</td><td class="whitespace-nowrap px-5 py-3">{{ m.operator }}</td>
          </tr>
        </tbody>
      </table>
    </div>
    <div v-else class="flex flex-col items-center gap-1 px-6 py-8 text-center">
      <span class="text-primary"><Icon name="history" :size="36" /></span>
      <h3 class="mt-1 font-bold">{{ t('rc.recentEmptyTitle') }}</h3>
      <p class="text-sm text-ink/70">{{ t('rc.recentEmptyBody') }}</p>
    </div>
  </section>

  <CameraScanner v-if="camera" @close="camera = false" @detect="camera = false; scan($event)" />

  <!-- printed through the browser print dialog (see styles.css) -->
  <Teleport to="body">
    <div class="sticker-sheet">
      <div v-for="l in lastLines" :key="l.isbn" class="sticker"><b>{{ l.shelf || '—' }}</b><span>{{ l.title }}</span><small>ISBN {{ l.isbn }} · ×{{ l.qty }}</small></div>
    </div>
  </Teleport>
</template>
