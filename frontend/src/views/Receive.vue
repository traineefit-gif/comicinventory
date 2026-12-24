<script setup>
import { useLoader } from '@/composables/useLoader.js'
import ErrorState from '@/components/ErrorState.vue'
import { MAX_QTY, useReceiptCart } from '@/composables/useReceiptCart.js'
import { validHttpUrl } from '@/utils/validation.js'
import { localized, movementName } from '@/utils/lang.js'
import { computed, nextTick, onBeforeUnmount, onMounted, reactive, ref } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { api } from '@/api'
import { t } from '@/i18n'
import { search } from '@/stores/search.js'
import { baht, fmtDateTime, num, today } from '@/utils/format.js'
import { useBookScanner, normIsbn, ISBN_RE } from '@/composables/useBookScanner.js'
import { isbnChecksumOk } from '@/utils/bookCode.js'
import { useItemSearch } from '@/composables/useItemSearch.js'
import Cover from '@/components/Cover.vue'
import Icon from '@/components/Icon.vue'
import StatusBadge from '@/components/StatusBadge.vue'
import ReceiveStart from '@/components/ReceiveStart.vue'
import { STOCK_STATUS } from '@/utils/stockStatus.js'

const LANGS = [['jp', '日本語', 'ja'], ['en', 'English', 'en'], ['th', 'ไทย', 'th']]
const INP = 'entry-input mt-1.5 h-10 w-full min-w-0 rounded-lg px-3 text-sm'
// Example values shown as placeholders in the new-book form.
const EXAMPLE = { title_jp: 'ONE PIECE', title_en: 'One Piece', title_th: 'วันพีซ', author_jp: '尾田栄一郎', author_en: 'Eiichiro Oda', author_th: 'เออิจิโระ โอดะ' }
const SMALL = 'h-10 rounded-lg border border-line bg-surface px-2 text-sm font-semibold focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary/30'

const bookName = (title, volume) => title + (volume != null && volume !== '' ? ` · ${t('book.volume')} ${volume}` : '')
const pick = (o, k) => o[k + '_en'] || o[k + '_th'] || o[k + '_jp'] || ''

let uid = 0
const { cart, totals, validPrices, cartError, step, onCartInput, onCartChange } = useReceiptCart('books')
const cur = ref(null) // entry being filled: { status: 'loading' | 'ready', isbn, found, book?, draft?, manual? } (manual = added by hand, ISBN optional)
const busy = ref(false)
const locations = ref([])
const series = ref([])
const msg = reactive({ text: '', tone: 'ok' })
const result = ref(null)
const lastLines = ref([])
const entryEl = ref(null)

const form = reactive({ isbn: '', year: '', publication_language: '', notes: '', qty: 1, cost: '', price: '', shelf: '', series: '', publisher: '', volume: '', cover_url: '', title_jp: '', title_en: '', title_th: '', author_jp: '', author_en: '', author_th: '' })
const formError = ref('')
const aiError = ref('')
const hint = ref('')
const researching = ref(false)

// a new book (typed by hand, or an ISBN that isn't in stock yet) opens as a floating card; a book already in stock stays inline
const entryFloats = computed(() => cur.value?.status === 'ready' && !cur.value.found)
const active = computed(() => !!(cur.value || cart.value.length))
const entryTitle = computed(() => cur.value?.found ? localized(cur.value.book, 'title') : localized(form, 'title') || cur.value?.draft?.title_raw || '')
const entryVolume = computed(() => cur.value?.found ? cur.value.book.volume_label || cur.value.book.volume : form.volume)
const entryIsbn = computed(() => cur.value?.manual ? normIsbn(form.isbn) : cur.value?.isbn || cur.value?.book?.isbn)
const entryStatus = computed(() => STOCK_STATUS[cur.value?.book?.status])
const say = (text = '', tone = 'ok') => { msg.text = text; msg.tone = tone }
const shelfCode = (id) => locations.value.find((x) => String(x.id) === String(id))?.code ?? ''
const msgClass = computed(() => ({ ok: 'bg-success/15 text-success', warn: 'bg-warning/15 text-warning', err: 'bg-danger-soft text-danger' }[msg.tone]))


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
    await openEntry({ isbn, found: !!r.found, book: r.book, draft: r.draft ?? {} })
  } catch (e) {
    if (e.name === 'AbortError') return
    cur.value = null
    say(t(e.reason === 'isbn check digit' ? 'rc.checkDigit' : 'state.errorBody'), 'err')
  }
}

// show the entry form: a looked-up / picked book, or a new one
let linkPrice = null // selling price sent from a Shopee order, used by the next entry opened
async function openEntry({ isbn = null, found = false, book = null, draft = {}, manual = false }) {
  const isOld = found, b = book, d = draft
  Object.assign(form, {
    isbn: '', year: '', publication_language: '', notes: '',
    qty: 1, cost: '', price: isOld && b.price ? b.price : '', shelf: isOld ? (b.location_id ?? '') : '', series: '',
    publisher: d.publisher ?? '', volume: d.volume_label ?? '', cover_url: d.cover_url ?? '',
    title_jp: d.title_jp ?? '', title_en: d.title_en ?? '', title_th: d.title_th ?? '',
    author_jp: d.author_jp ?? '', author_en: d.author_en ?? '', author_th: d.author_th ?? '',
  })
  if (linkPrice != null) { form.price = linkPrice; linkPrice = null }
  formError.value = ''
  aiError.value = ''
  hint.value = ''
  cur.value = { status: 'ready', isbn, found: isOld, book: b, draft: d, manual }
  await nextTick()
  entryEl.value?.querySelector(manual ? '[name=isbn]' : '[name=cost]')?.focus()
  entryEl.value?.scrollIntoView({ block: 'nearest', behavior: 'smooth' })
}
// a book typed in by hand (barcode unreadable / no ISBN)
function addManually() {
  lookupCtrl?.abort()
  say(); result.value = null
  openEntry({ manual: true, draft: { source: 'manual' } })
}

// the AI guessed wrong: search again (with the web), optionally with a title the user types
async function searchAgain() {
  if (researching.value || !cur.value || cur.value.found) return
  // a book added by hand: use the ISBN typed in the form if there is one, otherwise the title typed in the AI box
  const isbn = cur.value.manual ? normIsbn(form.isbn) : cur.value.isbn
  if (isbn && !ISBN_RE.test(isbn)) { aiError.value = t('rc.invalid'); return }
  if (!isbn && !hint.value.trim()) { aiError.value = t('rc.aiNeedHint'); return }
  const entry = cur.value
  lookupCtrl?.abort()
  lookupCtrl = new AbortController()
  researching.value = true
  aiError.value = ''
  try {
    const r = await api.lookupIsbn(isbn, lookupCtrl.signal, { hint: hint.value.trim() })
    if (cur.value !== entry) return
    if (r.found) { // the typed ISBN is already registered: receive that book
      const keep = { qty: form.qty, cost: form.cost }
      await openEntry({ isbn, found: true, book: r.book })
      Object.assign(form, keep)
      return say(t('rc.aiFoundOld'), 'ok')
    }
    const d = r.draft ?? {}
    for (const k of ['title', 'author']) for (const [l] of LANGS) form[`${k}_${l}`] = d[`${k}_${l}`] ?? ''
    Object.assign(form, { publisher: d.publisher ?? '', volume: d.volume_label ?? form.volume, cover_url: d.cover_url || form.cover_url })
    cur.value = { ...cur.value, draft: d }
    if (!d.source || d.source === 'manual') aiError.value = t('rc.againNone')
  } catch (e) { if (e.name !== 'AbortError' && cur.value === entry) aiError.value = t(e.reason === 'isbn check digit' ? 'rc.checkDigit' : 'state.errorBody') } finally { researching.value = false }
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
  const qty = Number(form.qty), cost = parseFloat(form.cost), price = parseFloat(form.price)
  const isOld = cur.value.found, b = cur.value.book
  const isbn = cur.value.manual ? normIsbn(form.isbn) || null : cur.value.isbn
  if (isbn && !ISBN_RE.test(isbn)) return fail(t('rc.invalid'))
  if (isbn && !isOld && !isbnChecksumOk(isbn)) return fail(t('rc.checkDigit'))
  const year = String(form.year).trim()
  if (!isOld && year && !(Number.isInteger(+year) && +year >= 1 && +year <= 9999)) return fail(t('rc.yearInvalid'))
  if (!isOld && !form.title_jp.trim() && !form.title_en.trim() && !form.title_th.trim()) return fail(t('rc.titleRequired'))
  if (!isOld && !validHttpUrl(form.cover_url)) return fail(t('rc.coverInvalid'))
  if (!Number.isInteger(qty) || qty < 1 || qty > MAX_QTY) return fail(t('rc.qtyRequired'))
  if (!validPrices(form)) return fail(t('rc.priceRequired'))
  let item
  if (isOld) {
    item = { isbn, bookId: b.id, title: b.title, volume: b.volume, cover_url: b.cover_url, oldPrice: b.price ?? null, stock: b.quantity ?? 0, newBook: null }
  } else {
    const nb = {}
    for (const k of ['title', 'author']) for (const [l] of LANGS) nb[`${k}_${l}`] = form[`${k}_${l}`].trim()
    nb.publisher = form.publisher.trim(); nb.volume_label = String(form.volume).trim(); nb.cover_url = form.cover_url.trim() || null
    nb.publication_year = year ? +year : null; nb.notes = form.notes.trim()
    nb.publication_language = form.publication_language.trim() || null
    item = { isbn, bookId: null, title: pick(nb, 'title'), volume: nb.volume_label, cover_url: nb.cover_url, oldPrice: null, stock: 0, newBook: nb }
  }
  Object.assign(item, { key: ++uid, qty, cost, price, locationId: String(form.shelf ?? '') })
  cart.value.unshift(item)
  cur.value = null
  result.value = null
  say(t('rc.addedCart', { name: bookName(item.title, item.volume), n: qty }), 'ok')
}
const stepForm = (d) => { form.qty = Math.min(MAX_QTY, Math.max(1, (+form.qty || 1) + d)) }

// ---------- cart ----------
async function confirm() {
  if (!cart.value.length || busy.value) return
  const errorKey = cartError()
  if (errorKey) return say(t(errorKey), 'err')
  busy.value = true
  say()
  try {
    const r = await api.receiveBatch({ items: cart.value.map((i) => ({ isbn: i.isbn, book_id: i.bookId, quantity: i.qty, cost_price: i.cost, sell_price: i.price, location_id: i.locationId || null, new_book: i.newBook })) })
    lastLines.value = cart.value.map((i) => ({ key: i.key, isbn: i.isbn, title: bookName(i.title, i.volume), qty: i.qty, shelf: shelfCode(i.locationId) }))
    cart.value = []
    result.value = r
    loadRecent()
  } catch { say(t('form.saveError'), 'err') } finally { busy.value = false }
}

// Simple text labels (shelf, title, ISBN) printed through the browser print dialog.
function finishPrint() {
  document.body.classList.remove('print-stickers')
  window.removeEventListener('afterprint', finishPrint)
}
function printStickers() {
  document.body.classList.add('print-stickers')
  window.addEventListener('afterprint', finishPrint)
  window.print()
}

// ---------- start screen ----------
const startScan = computed(() => ({ badge: 'ISBN', title: t('rc.startIsbnTitle'), icon: 'barcode', placeholder: t('rc.typeIsbnPh'), button: t('rc.startScanBook'), check: t('rc.check'), cameraMode: 'book' }))
const startFind = computed(() => ({ badge: t('rc.startManualBadge'), title: t('rc.manualBtn'), icon: 'pencil', button: t('rc.manualBtn'), search: false }))

// ---------- search results ----------
const { found, state: foundState } = useItemSearch('books')
function choose(b) { // a book with no ISBN is opened by id
  search.value = ''
  if (b.isbn) return scan(b.isbn)
  say(); result.value = null
  const existing = cart.value.find((i) => i.bookId === b.id)
  if (existing) { existing.qty = Math.min(MAX_QTY, existing.qty + 1); return say(t('rc.addedAgain', { name: bookName(existing.title, existing.volume), n: existing.qty }), 'ok') }
  openEntry({ found: true, book: b })
}
useBookScanner(scan)

// ---------- recent receipts today ----------
const { data: recent, status: recentStatus, load: loadRecent } = useLoader(signal =>
  api.listMovements({ from: today(), to: today(), activity: 'receive', item_type: 'books', page: 1, limit: 5 }, signal))

// opened from a Shopee order: /books/receive?book=<id>&price=<unit price>
const route = useRoute()
const router = useRouter()
async function fromLink() {
  const id = String(route.query.book ?? '')
  if (!/^\d{1,18}$/.test(id)) return
  const price = Number(route.query.price)
  linkPrice = route.query.price != null && Number.isFinite(price) && price >= 0 ? String(price) : null
  router.replace({ query: {} }) // a reload should not open it again
  try { await choose((await api.bookShelves({ id })).book) } catch (e) { say(e.status === 404 ? t('is.notFound') : t('state.errorBody'), e.status === 404 ? 'warn' : 'err') } finally { linkPrice = null }
}

const ctrls = []
onMounted(() => {
  loadRecent()
  fromLink()
  const c1 = new AbortController(), c2 = new AbortController()
  ctrls.push(c1, c2)
  api.activeLocations(c1.signal).then((rows) => { locations.value = rows }).catch(() => {}) // shelf is optional
  api.listSeries(c2.signal).then((r) => { series.value = r ?? [] }).catch(() => {})
})
onBeforeUnmount(() => {
  finishPrint()
  for (const c of [lookupCtrl, ...ctrls]) c?.abort()
})
</script>

<template>
  <div class="flex flex-wrap items-start gap-3">
    <span class="mt-0.5 text-primary"><Icon name="scan" :size="40" :sw="2.2" /></span>
    <div class="min-w-0 flex-1">
      <h1 class="text-2xl font-bold">{{ t('nav.receive') }}</h1>
    </div>
  </div>

  <ReceiveStart :scan="startScan" :find="startFind" @code="scan" @find="addManually" />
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

  <div v-if="active" class="grid items-start gap-5 lg:grid-cols-3">
    <div class="space-y-4 lg:col-span-2">
      <!-- the book that was just scanned -->
      <div v-if="cur?.status === 'loading'" role="status" class="card flex items-center gap-4 p-5">
        <div class="skeleton h-20 w-14"></div>
        <div class="flex-1 space-y-2"><div class="skeleton h-5 w-2/3"></div><div class="skeleton h-4 w-1/3"></div></div>
        <span class="text-sm text-ink/70">{{ t('rc.searching') }}</span>
      </div>
      <Teleport v-else-if="cur" to="body" :disabled="!entryFloats">
      <div :class="entryFloats ? 'entry-modal modal-root' : ''" @keydown.esc="entryFloats && (cur = null)">
      <form ref="entryEl" novalidate class="receive-entry" :role="entryFloats ? 'dialog' : null" :aria-modal="entryFloats ? 'true' : null" @submit.prevent="addToCart">
        <header class="entry-hero">
          <Cover :src="cur.found ? cur.book.cover_url : form.cover_url.trim() || null" :title="entryTitle" :volume="entryVolume" class="entry-cover" />
          <div class="min-w-0 space-y-2">
            <div class="flex flex-wrap items-center gap-2">
              <span class="entry-pill"><Icon name="book" :size="14" />{{ t(cur.found ? 'rc.foundBadge' : 'rc.newBadge') }}</span>
              <span v-if="entryStatus" class="entry-pill entry-status" :data-status="cur.book.status">{{ t(entryStatus.label) }}</span>
            </div>
            <h2 class="text-xl leading-snug font-bold wrap-break-word sm:text-2xl">{{ entryTitle ? bookName(entryTitle, entryVolume) : t(cur.manual ? 'rc.manualTitle' : 'rc.newTitle') }}</h2>
            <p class="entry-muted text-sm">ISBN <span class="tabular-nums">{{ entryIsbn || '–' }}</span></p>
            <p v-if="cur.found" class="entry-muted flex flex-wrap gap-x-4 gap-y-1 text-sm">
              <span>{{ t('book.remaining') }} <b v-if="cur.book.quantity != null">{{ num(cur.book.quantity) }} {{ t('unit.books') }}</b><span v-else>–</span></span>
              <span>{{ t('rc.curPrice') }} <b>{{ baht(cur.book.price) }}</b></span>
              <span>{{ t('rc.curShelf') }} <b>{{ cur.book.location_code || t('rc.none') }}</b></span>
            </p>
            <p v-else-if="cur.manual" class="entry-muted text-xs">{{ t('rc.manualHint') }}</p>
            <p v-else-if="cur.draft.source" class="entry-muted text-xs">
              {{ t(cur.draft.source === 'ai' && cur.draft.confidence === 'low' ? 'rc.srcAiLow' : { set: 'rc.srcSet', ai: 'rc.srcAi', manual: 'rc.srcManual' }[cur.draft.source]) }}
            </p>
          </div>
        </header>

        <template v-if="!cur.found">
          <section class="entry-section" aria-labelledby="receive-ai">
            <h3 id="receive-ai" class="entry-heading"><Icon name="search" :size="17" />{{ t('rc.sectionAi') }}</h3>
            <label v-if="cur.manual" class="block text-sm font-medium">{{ t('rc.fIsbn') }}
              <input v-model="form.isbn" name="isbn" inputmode="text" maxlength="20" :placeholder="t('rc.fIsbnPh')" :class="INP">
            </label>
            <div class="flex flex-wrap items-end gap-2">
              <label class="min-w-0 flex-[1_1_15rem] text-sm font-medium">
                <span class="entry-muted">{{ t(cur.manual ? 'rc.aiManualHint' : 'rc.againHint') }}</span>
                <input v-model="hint" maxlength="200" :placeholder="t('rc.againPh')" :class="INP" @keydown.enter.prevent="searchAgain">
              </label>
              <button type="button" class="btn btn-primary max-sm:w-full" :disabled="researching" @click="searchAgain"><Icon name="search" :size="16" />{{ researching ? t('rc.againBusy') : t('rc.sectionAi') }}</button>
            </div>
            <p v-if="aiError" role="alert" class="entry-error">{{ aiError }}</p>
          </section>

          <section class="entry-section" aria-labelledby="receive-basics">
            <h3 id="receive-basics" class="entry-heading"><Icon name="book" :size="17" />{{ t('rc.sectionBasics') }}</h3>
            <label class="block text-sm font-medium">{{ t('rc.seriesPick') }}
              <input v-model="form.series" list="series-list" autocomplete="off" :placeholder="t('rc.seriesPh')" :class="INP" @change="onSeries">
              <datalist id="series-list"><option v-for="s in series" :key="s.label" :value="s.label" /></datalist>
              <span class="entry-hint">{{ t('rc.seriesHint') }}</span>
            </label>
            <fieldset v-for="prefix in ['title', 'author']" :key="prefix" class="min-w-0">
              <legend class="mb-2 text-sm font-semibold">
                {{ t(prefix === 'title' ? 'rc.gTitle' : 'rc.gAuthor') }}
                <span v-if="prefix === 'title'" class="entry-muted ml-1 text-xs font-normal">({{ t('rc.gTitleHint') }})</span>
              </legend>
              <div class="entry-grid entry-grid-three">
                <label v-for="[key, label, lang] in LANGS" :key="key" class="entry-muted block text-xs font-medium">
                  <span :lang="lang">{{ label }}</span>
                  <input v-model="form[`${prefix}_${key}`]" :lang="lang" :name="`${prefix}_${key}`" maxlength="200" :placeholder="EXAMPLE[`${prefix}_${key}`]" :class="INP">
                </label>
              </div>
            </fieldset>
            <div class="entry-grid">
              <label class="block text-sm font-medium">{{ t('rc.fLanguage') }}
                <input v-model="form.publication_language" name="publication_language" maxlength="80" list="receive-languages" :placeholder="t('rc.exLanguage')" :class="INP">
                <datalist id="receive-languages"><option v-for="[, label] in LANGS" :key="label" :value="label" /></datalist>
              </label>
              <label class="block text-sm font-medium">{{ t('rc.fYear') }}<input v-model="form.year" name="year" type="number" min="1" max="9999" inputmode="numeric" placeholder="2015" :class="INP"></label>
            </div>
          </section>

          <section class="entry-section" aria-labelledby="receive-details">
            <h3 id="receive-details" class="entry-heading"><Icon name="clipboard" :size="17" />{{ t('rc.sectionDetails') }}</h3>
            <div class="entry-grid">
              <label class="block text-sm font-medium">{{ t('rc.fPublisher') }}<input v-model="form.publisher" lang="en" maxlength="120" placeholder="Shueisha" :class="INP"></label>
              <label class="block text-sm font-medium">{{ t('rc.fVolume') }}<input v-model="form.volume" maxlength="20" placeholder="1" :class="INP"></label>
            </div>
            <label class="block text-sm font-medium">{{ t('rc.fCover') }}
              <input v-model="form.cover_url" type="url" inputmode="url" placeholder="https://example.com/cover.jpg" maxlength="500" :class="INP">
              <span class="entry-hint">{{ t('rc.fCoverHint') }}</span>
            </label>
            <label class="block text-sm font-medium">{{ t('rc.fNotes') }}
              <textarea v-model="form.notes" rows="2" maxlength="1000" :placeholder="t('rc.exNotes')" :class="[INP, 'min-h-20 resize-y py-2']"></textarea>
            </label>
          </section>
        </template>

        <section class="entry-section entry-stock" aria-labelledby="receive-stock">
          <h3 id="receive-stock" class="entry-heading"><Icon name="box" :size="17" />{{ t('rc.sectionStock') }}</h3>
          <div class="entry-grid entry-grid-four">
            <div class="text-sm font-medium">
              <label for="receive-quantity">{{ t('rc.fQty') }}</label>
              <div class="mt-1.5 grid grid-cols-[2.5rem_minmax(0,1fr)_2.5rem] gap-1">
                <button type="button" class="btn !px-0" :aria-label="t('rc.dec')" :disabled="form.qty === 1" @click="stepForm(-1)"><Icon name="minus" :size="16" :sw="2.5" /></button>
                <input id="receive-quantity" v-model="form.qty" name="qty" type="number" min="1" :max="MAX_QTY" :class="[INP, 'qty-input !mt-0 !px-1 text-center font-bold']">
                <button type="button" class="btn !px-0" :aria-label="t('rc.inc')" :disabled="form.qty >= MAX_QTY" @click="stepForm(1)"><Icon name="plus" :size="16" :sw="2.5" /></button>
              </div>
            </div>
            <label class="block text-sm font-medium">{{ t('rc.fCost') }}<input v-model="form.cost" name="cost" type="number" min="0" step="0.01" inputmode="decimal" placeholder="0.00" :class="INP"><span class="entry-hint">{{ t('rc.fCostHint') }}</span></label>
            <label class="block text-sm font-medium">{{ t('rc.fPrice') }}<input v-model="form.price" name="price" type="number" min="0" step="0.01" inputmode="decimal" placeholder="0.00" :class="INP"><span v-if="cur.found" class="entry-hint">{{ t('rc.fPriceHint') }}</span></label>
            <label class="block text-sm font-medium">{{ t('rc.fShelf') }}
              <select v-model="form.shelf" name="shelf" :class="INP"><option value="">{{ t('rc.shelfLater') }}</option><option v-for="l in locations" :key="l.id" :value="l.id">{{ l.code }} · {{ l.zone }}</option></select>
            </label>
          </div>
        </section>
        <p v-if="formError" role="alert" class="entry-error">{{ formError }}</p>
        <div class="flex flex-wrap justify-end gap-2">
          <button type="button" class="btn" @click="cur = null">{{ t('action.cancel') }}</button>
          <button type="submit" class="btn btn-primary"><Icon name="plus" :size="16" :sw="2.5" />{{ t('rc.addCart') }}</button>
        </div>
      </form>
      </div>
      </Teleport>

      <!-- cart rows -->
      <ul v-if="cart.length" class="space-y-3">
        <li v-for="(it, i) in cart" :key="it.key" class="card flex flex-wrap items-center gap-3 p-3">
          <Cover :src="it.cover_url" :title="it.title" :volume="it.volume" class="h-16 w-12 shrink-0 rounded-lg" />
          <div class="min-w-0 flex-1 basis-44">
            <h3 class="truncate font-semibold" :title="bookName(it.title, it.volume)">{{ bookName(it.title, it.volume) }}</h3>
            <p class="text-xs text-ink/60">ISBN {{ it.isbn || '–' }}</p>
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
        <button type="button" class="btn btn-primary !min-h-11" :disabled="!cart.length || busy" @click="confirm"><Icon name="check" :size="18" :sw="2.5" />{{ busy ? t('rc.saving') : t('rc.confirm') }}</button>
        <button type="button" class="btn" :disabled="!cart.length || busy" @click="cart = []; say()">{{ t('rc.clear') }}</button>
      </div>
    </aside>
  </div>

  <!-- search results -->
  <section v-if="search && foundState !== 'idle'" class="card p-4">
    <div v-if="foundState === 'loading'" role="status" :aria-label="t('state.loading')" class="space-y-2"><div class="skeleton h-12"></div><div class="skeleton h-12"></div></div>
    <p v-else-if="foundState === 'error'" role="alert" class="text-danger">{{ t('state.errorBody') }}</p>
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
      <RouterLink to="/movements" class="hidden items-center gap-1 text-sm font-semibold text-primary hover:underline sm:flex">{{ t('rc.viewAll') }}<Icon name="chevronRight" :size="16" /></RouterLink>
      <button type="button" class="btn gap-1.5 !rounded-full !min-h-9 !px-3.5 !text-[13px]" :disabled="recentStatus === 'loading'" @click="loadRecent()"><Icon name="refresh" :size="16" class="text-primary" />{{ t('rc.refresh') }}</button>
    </div>
    <div v-if="recentStatus === 'loading'" class="space-y-2 px-5 pb-5"><div class="skeleton h-9"></div><div class="skeleton h-9"></div></div>
    <ErrorState v-else-if="recentStatus === 'error'" @retry="loadRecent()" />
    <div v-else-if="recent.items.length" class="overflow-x-auto">
      <table class="w-full min-w-[680px] text-sm">
        <thead class="bg-secondary/40"><tr><th v-for="k in ['mv.colDate', 'mv.colItem', 'mv.colQty', 'mv.colBy', 'mv.colNote']" :key="k" scope="col" class="px-5 py-2.5 text-left text-sm font-semibold text-ink/80">{{ t(k) }}</th></tr></thead>
        <tbody>
          <tr v-for="m in recent.items" :key="m.id" class="border-t border-line">
            <td class="whitespace-nowrap px-5 py-3">{{ fmtDateTime(m.at) }}</td>
            <td class="px-5 py-3"><div class="flex items-center gap-3"><Cover :src="m.cover_url" :title="movementName(m)" class="h-11 w-8 shrink-0 rounded-md" /><span class="font-medium">{{ movementName(m) }}</span></div></td>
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
      <p class="text-sm text-ink/70">{{ t('rc.recentEmptyBody') }}</p>
    </div>
  </section>


  <!-- printed through the browser print dialog (see styles.css) -->
  <Teleport to="body">
    <div class="sticker-sheet">
      <div v-for="l in lastLines" :key="l.key" class="sticker"><b>{{ l.shelf || '—' }}</b><span>{{ l.title }}</span><small><template v-if="l.isbn">ISBN {{ l.isbn }} · </template>×{{ l.qty }}</small></div>
    </div>
  </Teleport>
</template>

<style scoped>
.receive-entry {
  --entry-border: var(--color-line);
  --entry-muted: var(--color-muted);
  container-type: inline-size;
  display: grid;
  gap: 0.75rem;
  padding: clamp(0.75rem, 2vw, 1rem);
  min-width: 0;
  border: 1px solid var(--entry-border);
  border-radius: 1.25rem;
  background: var(--color-surface);
  color: var(--color-ink);
  box-shadow: var(--shadow-card);
}

.entry-hero {
  display: grid;
  grid-template-columns: auto minmax(0, 1fr);
  align-items: center;
  gap: clamp(0.75rem, 2.5vw, 1.25rem);
  padding: clamp(0.875rem, 2vw, 1.375rem);
  border: 1px solid color-mix(in srgb, var(--color-primary) 30%, var(--color-line));
  border-radius: 0.875rem;
  background: radial-gradient(ellipse at 110% 125%, color-mix(in srgb, var(--color-primary) 28%, transparent), transparent 65%), linear-gradient(120deg, color-mix(in srgb, var(--color-primary) 14%, var(--color-surface)), var(--color-surface) 75%);
}

.entry-cover {
  width: clamp(4.25rem, 14cqw, 6.75rem);
  aspect-ratio: 3 / 4;
  border-radius: 0.65rem;
  box-shadow: 0 6px 16px rgb(0 0 0 / 22%);
}

.entry-pill {
  display: inline-flex;
  align-items: center;
  gap: 0.35rem;
  padding: 0.25rem 0.625rem;
  border-radius: 999px;
  background: var(--color-primary);
  color: #fff;
  font-size: 0.75rem;
  font-weight: 600;
}

.entry-status { --c: var(--color-muted); background: color-mix(in srgb, var(--c) 16%, var(--color-surface)); color: color-mix(in srgb, var(--c) 75%, var(--color-ink)); }
.entry-status[data-status="in_stock"] { --c: var(--color-success); }
.entry-status[data-status="low_stock"] { --c: var(--color-warning); }
.entry-status[data-status="out_of_stock"] { --c: var(--color-danger); }

.qty-input { appearance: textfield; }
.qty-input::-webkit-inner-spin-button { appearance: none; }

</style>
