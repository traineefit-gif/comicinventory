<script setup>
import { computed, onBeforeUnmount, onMounted, reactive, ref, watch } from 'vue'
import { RouterLink } from 'vue-router'
import { api } from '@/api'
import { t } from '@/i18n'
import { localized } from '@/utils/lang.js'
import { search } from '@/stores/search.js'
import { fmtDateTime, num } from '@/utils/format.js'
import CameraScanner from '@/components/CameraScanner.vue'
import Cover from '@/components/Cover.vue'
import Icon from '@/components/Icon.vue'
import StatusBadge from '@/components/StatusBadge.vue'

const ISBN_RE = /^([0-9]{13}|[0-9]{9}[0-9X])$/
const MAX_QTY = 9999
const NOTE_MAX = 100
const PURPOSES = [['sale', 'is.sale', 'box'], ['use', 'is.use', 'layers'], ['other', 'is.other', 'dots']]
const INP = 'h-11 w-full rounded-xl border border-line bg-surface px-3 text-sm font-medium focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary/30'

const money = (n) => Number(n).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })
const normIsbn = (s) => s.replace(/[\s-]/g, '').toUpperCase()
const bookName = (title, volume) => title + (volume != null && volume !== '' ? ` · ${t('book.volume')} ${volume}` : '')

const cur = ref(null) // { status: 'loading' | 'ready', isbn, book?, shelves? }
const camera = ref(false)
const busy = ref(false)
const msg = reactive({ text: '', tone: 'ok' })
const form = reactive({ qty: 1, price: '', purpose: 'sale', note: '', shelf: '' })
const say = (text = '', tone = 'ok') => { msg.text = text; msg.tone = tone }
const msgClass = computed(() => ({ ok: 'bg-success/15 text-success', warn: 'bg-warning/15 text-warning', err: 'bg-danger-soft text-danger' }[msg.tone]))

const book = computed(() => cur.value?.book)
const shelves = computed(() => cur.value?.shelves ?? [])
const shelf = computed(() => shelves.value.find((s) => String(s.location_id) === String(form.shelf)))
const maxQty = computed(() => Math.min(MAX_QTY, shelf.value?.quantity ?? 0))
const title = computed(() => (book.value ? localized(book.value, 'title') : ''))
const author = computed(() => (book.value ? localized(book.value, 'author') : ''))

// ---------- lookup ----------
let lookupCtrl = null
async function scan(raw) {
  const isbn = normIsbn(raw)
  if (!isbn) return
  if (!ISBN_RE.test(isbn)) return say(t('rc.invalid'), 'err')
  say()
  lookupCtrl?.abort()
  lookupCtrl = new AbortController()
  cur.value = { status: 'loading', isbn }
  try {
    const r = await api.bookShelves(isbn, lookupCtrl.signal)
    if (!r.shelves.length) { cur.value = null; return say(t('is.noStock'), 'warn') }
    Object.assign(form, { qty: 1, price: r.book.price ?? '', purpose: 'sale', note: '', shelf: r.shelves[0].location_id })
    cur.value = { status: 'ready', isbn, book: r.book, shelves: r.shelves }
  } catch (e) {
    if (e.name === 'AbortError') return
    cur.value = null
    say(e.status === 404 ? t('is.notFound') : t('state.errorBody'), e.status === 404 ? 'warn' : 'err')
  }
}

// ---------- header search box (same one the receive page uses) ----------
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
const searchEl = () => document.getElementById('search')
const onSearchKey = (e) => { // typing an ISBN into the top search box and pressing Enter opens it
  if (e.key !== 'Enter') return
  const isbn = normIsbn(e.target.value)
  if (ISBN_RE.test(isbn)) { search.value = ''; scan(isbn) }
}

// ---------- form ----------
const stepQty = (d) => { form.qty = Math.min(maxQty.value, Math.max(1, (+form.qty || 1) + d)) }
const onShelf = () => { form.qty = Math.min(+form.qty || 1, maxQty.value || 1) }

async function confirm() {
  if (busy.value || cur.value?.status !== 'ready') return
  const qty = Math.floor(+form.qty), price = parseFloat(form.price)
  if (!(qty >= 1)) return say(t('rc.qtyRequired'), 'err')
  if (qty > maxQty.value) return say(t('is.tooMany', { n: maxQty.value }), 'err')
  if (String(form.price).trim() === '' || !(price >= 0)) return say(t('is.priceReq'), 'err')
  busy.value = true
  say()
  try {
    await api.issueBook({ isbn: cur.value.isbn, quantity: qty, unit_price: price, purpose: form.purpose, note: form.note.trim(), location_id: form.shelf })
    say(t('is.done', { name: bookName(title.value, book.value.volume), n: qty }), 'ok')
    cur.value = null
    loadRecent()
  } catch (e) {
    say(e.status === 409 ? t('is.tooMany', { n: maxQty.value }) : t('form.saveError'), 'err')
    if (e.status === 409) scan(cur.value.isbn) // stock changed meanwhile: reload it
  } finally { busy.value = false }
}

// ---------- recent issues ----------
const recent = reactive({ status: 'loading', rows: [] })
let recentCtrl = null
function loadRecent() {
  recentCtrl?.abort(); recentCtrl = new AbortController()
  recent.status = 'loading'
  api.recentIssues(5, recentCtrl.signal)
    .then((r) => { recent.rows = r.items ?? []; recent.status = 'ok' })
    .catch((e) => { if (e.name !== 'AbortError') { recent.rows = []; recent.status = 'ok' } })
}

// Barcode scanners type the digits and press Enter; capture that when no field is focused.
let buf = '', lastKey = 0
const onKey = (e) => {
  if (e.ctrlKey || e.metaKey || e.altKey || /^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName) || e.target.isContentEditable) return
  const now = Date.now()
  if (now - lastKey > 300) buf = ''
  lastKey = now
  if (e.key === 'Enter') { const v = buf; buf = ''; if (v) scan(v) }
  else if (/^[0-9xX]$/.test(e.key)) buf += e.key
}

onMounted(() => {
  document.addEventListener('keydown', onKey)
  searchEl()?.addEventListener('keydown', onSearchKey)
  loadRecent()
  if (search.value) runSearch()
})
onBeforeUnmount(() => {
  clearTimeout(searchTimer)
  for (const c of [lookupCtrl, searchCtrl, recentCtrl]) c?.abort()
  document.removeEventListener('keydown', onKey)
  searchEl()?.removeEventListener('keydown', onSearchKey)
})
</script>

<template>
  <div>
    <h1 class="flex items-center gap-2 text-2xl font-bold"><Icon name="scan" :size="28" />{{ t('nav.issue') }}</h1>
  </div>
  <p v-if="msg.text" role="status" aria-live="polite" class="rounded-xl px-4 py-3 text-sm font-medium" :class="msgClass">{{ msg.text }}</p>

  <!-- scan bar -->
  <section class="card flex flex-wrap items-center gap-4 border border-primary/40 p-4 shadow-[0_0_30px_-12px] shadow-primary/50">
    <button type="button" :aria-label="t('cam.open')" class="flex min-w-0 items-center gap-4 rounded-xl p-1 text-left hover:bg-primary/10 focus-visible:outline-2 focus-visible:outline-primary" @click="camera = true">
      <span class="grid h-14 w-14 shrink-0 place-items-center rounded-xl border-2 border-dashed border-primary text-primary"><Icon name="camera" :size="28" /></span>
      <span class="min-w-0"><b class="block">{{ t('is.scanTitle') }}</b><span class="text-sm text-ink/70">{{ t('is.scanSub') }}</span></span>
    </button>
    <button type="button" class="btn !min-h-11 gap-2 sm:ml-auto" @click="searchEl()?.focus()"><Icon name="search" :size="18" />{{ t('rc.searchBtn') }}</button>
  </section>

  <section v-if="search && foundState !== 'idle'" class="card p-4">
    <div v-if="foundState === 'loading'" role="status" :aria-label="t('state.loading')" class="space-y-2"><div class="skeleton h-12"></div><div class="skeleton h-12"></div></div>
    <template v-else>
      <h2 class="mb-3 text-base font-bold">{{ t('rc.searchResults') }}</h2>
      <ul v-if="found.length" class="divide-y divide-line">
        <li v-for="b in found" :key="b.id" class="flex items-center gap-3 py-2">
          <Cover :src="b.cover_url" :title="b.title" :volume="b.volume" class="h-14 w-10 shrink-0 rounded-lg" />
          <div class="min-w-0 flex-1"><p class="truncate font-semibold">{{ bookName(localized(b, 'title'), b.volume) }}</p><p class="text-xs text-ink/60">ISBN {{ b.isbn ?? '–' }} · {{ t('book.remaining') }} {{ num(b.quantity) }}</p></div>
          <StatusBadge :status="b.status" />
          <button type="button" class="btn btn-primary !min-h-9 !px-3 !text-[13px]" @click="choose(b)">{{ t('rc.pick') }}</button>
        </li>
      </ul>
      <p v-else class="py-6 text-center text-sm text-ink/70">{{ t('rc.noResults') }}</p>
    </template>
  </section>

  <div v-if="cur?.status === 'loading'" role="status" class="card flex items-center gap-4 p-5">
    <div class="skeleton h-20 w-14"></div>
    <div class="flex-1 space-y-2"><div class="skeleton h-5 w-2/3"></div><div class="skeleton h-4 w-1/3"></div></div>
    <span class="text-sm text-ink/70">{{ t('rc.searching') }}</span>
  </div>

  <div v-else-if="cur?.status === 'ready'" class="grid items-start gap-5 lg:grid-cols-2">
    <!-- book -->
    <section class="card space-y-4 p-5" :aria-label="t('is.bookInfo')">
      <h2 class="flex items-center gap-2 font-bold"><Icon name="book" :size="20" class="text-primary" />{{ t('is.bookInfo') }}</h2>
      <div class="flex gap-4">
        <Cover :src="book.cover_url" :title="title" :volume="book.volume" class="aspect-[3/4] w-32 shrink-0 rounded-xl sm:w-36" />
        <div class="min-w-0 flex-1 space-y-2">
          <h3 class="text-xl font-bold">{{ bookName(title, book.volume) }}</h3>
          <p v-if="author" class="text-sm text-ink/70">{{ author }}</p>
          <dl class="space-y-1.5 text-sm">
            <div class="flex gap-2"><dt class="w-20 shrink-0 text-ink/60">ISBN</dt><dd>{{ book.isbn }}</dd></div>
            <div v-if="book.publisher" class="flex gap-2"><dt class="w-20 shrink-0 text-ink/60">{{ t('detail.publisher') }}</dt><dd>{{ book.publisher }}</dd></div>
          </dl>
        </div>
      </div>
      <div class="space-y-2 border-t border-line pt-4">
        <p class="flex flex-wrap items-center gap-2 text-sm"><Icon name="box" :size="18" class="text-primary" />{{ t('is.remaining') }}<StatusBadge :status="book.status" /></p>
        <p class="text-3xl font-bold text-primary">{{ num(book.quantity) }} <span class="text-xl">{{ t('unit.books') }}</span></p>
        <p class="flex flex-wrap items-center gap-2 text-sm"><Icon name="shelf" :size="18" class="text-primary" />{{ t('is.shelfNow') }}
          <span v-for="s in shelves" :key="s.location_id" class="rounded-full bg-secondary px-3 py-1 text-xs font-semibold text-primary">{{ s.code }}<template v-if="s.zone"> · {{ s.zone }}</template> ({{ s.quantity }})</span>
        </p>
      </div>
    </section>

    <!-- issue form -->
    <form class="card space-y-4 p-5" novalidate @submit.prevent="confirm">
      <h2 class="flex items-center gap-2 font-bold"><Icon name="box" :size="20" class="text-primary" />{{ t('is.detail') }}</h2>

      <label v-if="shelves.length > 1" class="block text-sm font-medium">{{ t('is.fromShelf') }}
        <select v-model="form.shelf" :class="[INP, 'mt-1.5']" @change="onShelf"><option v-for="s in shelves" :key="s.location_id" :value="s.location_id">{{ s.code }} ({{ s.quantity }})</option></select>
      </label>

      <div class="block text-sm font-medium">{{ t('is.qty') }} <span class="text-danger">*</span>
        <div class="mt-1.5 flex items-center gap-2">
          <button type="button" class="btn btn-primary !min-h-11 w-11 !px-0" :aria-label="t('rc.dec')" @click="stepQty(-1)"><Icon name="minus" :size="16" :sw="2.5" /></button>
          <input v-model="form.qty" type="number" min="1" :max="maxQty" :aria-label="t('is.qty')" :class="[INP, '!w-28 text-center font-bold']">
          <button type="button" class="btn btn-primary !min-h-11 w-11 !px-0" :aria-label="t('rc.inc')" @click="stepQty(1)"><Icon name="plus" :size="16" :sw="2.5" /></button>
          <span class="text-sm text-ink/70">{{ t('unit.books') }}</span>
        </div>
      </div>

      <label class="block text-sm font-medium">{{ t('is.price') }} <span class="text-danger">*</span>
        <span class="mt-1.5 flex items-center gap-2">
          <input v-model="form.price" type="number" min="0" step="0.01" inputmode="decimal" placeholder="0.00" :class="INP"><span class="text-sm text-ink/70">THB</span>
        </span>
        <span class="mt-1.5 flex items-center gap-1.5 text-xs font-normal text-ink/60"><Icon name="alert" :size="14" />{{ t('is.priceHint') }}</span>
      </label>

      <fieldset>
        <legend class="text-sm font-medium">{{ t('is.purpose') }} <span class="text-danger">*</span></legend>
        <div class="mt-1.5 grid grid-cols-3 gap-2">
          <button v-for="[v, key, ic] in PURPOSES" :key="v" type="button" :aria-pressed="form.purpose === v" class="btn !min-h-11 gap-1.5" :class="form.purpose === v ? 'btn-primary' : ''" @click="form.purpose = v">
            <Icon :name="ic" :size="16" />{{ t(key) }}
          </button>
        </div>
      </fieldset>

      <label class="block text-sm font-medium">{{ t('is.note') }}
        <input v-model="form.note" :maxlength="NOTE_MAX" :placeholder="t('is.notePh')" :class="[INP, 'mt-1.5']">
        <span class="mt-1 block text-right text-xs font-normal text-ink/60">{{ form.note.length }} / {{ NOTE_MAX }}</span>
      </label>

      <div class="flex justify-end"><button type="submit" class="btn btn-primary !min-h-12 gap-2 px-6" :disabled="busy"><Icon name="check" :size="18" :sw="2.5" />{{ busy ? t('is.saving') : t('is.confirm') }}</button></div>
    </form>
  </div>

  <!-- recent issues -->
  <section class="card p-5" :aria-label="t('is.recent')">
    <div class="mb-3 flex items-center justify-between gap-3">
      <h2 class="flex items-center gap-2 font-bold"><Icon name="history" :size="20" class="text-primary" />{{ t('is.recent') }}</h2>
      <RouterLink to="/movements" class="text-sm font-semibold text-primary hover:underline">{{ t('rc.viewAll') }} ›</RouterLink>
    </div>
    <div v-if="recent.status === 'loading'" class="space-y-2" role="status"><div class="skeleton h-10"></div><div class="skeleton h-10"></div></div>
    <p v-else-if="!recent.rows.length" class="py-4 text-center text-sm text-ink/70">{{ t('is.empty') }}</p>
    <div v-else class="overflow-x-auto">
      <table class="w-full min-w-[34rem] text-left text-sm">
        <thead><tr class="bg-secondary/60 text-xs text-ink/70"><th class="rounded-l-lg px-3 py-2 font-semibold">{{ t('is.when') }}</th><th class="px-3 py-2 font-semibold">{{ t('is.item') }}</th><th class="px-3 py-2 font-semibold">{{ t('is.amount') }}</th><th class="px-3 py-2 font-semibold">{{ t('is.issuedPrice') }}</th><th class="rounded-r-lg px-3 py-2 font-semibold">{{ t('is.by') }}</th></tr></thead>
        <tbody>
          <tr v-for="r in recent.rows" :key="r.id" class="border-b border-line last:border-0">
            <td class="whitespace-nowrap px-3 py-2.5">{{ fmtDateTime(r.at) }}</td>
            <td class="px-3 py-2.5"><span class="flex items-center gap-2"><Cover :src="r.cover_url" :title="localized(r, 'title')" :volume="r.volume_label" class="h-9 w-7 shrink-0 rounded" />{{ bookName(localized(r, 'title'), r.volume_label) }}</span></td>
            <td class="whitespace-nowrap px-3 py-2.5">{{ r.quantity }} {{ t('unit.books') }}</td>
            <td class="whitespace-nowrap px-3 py-2.5">{{ r.unit_price != null ? `${money(r.unit_price)} ${t('is.baht')}` : '–' }}</td>
            <td class="whitespace-nowrap px-3 py-2.5">{{ r.operator || '–' }}</td>
          </tr>
        </tbody>
      </table>
    </div>
  </section>

  <CameraScanner v-if="camera" @detect="(c) => { camera = false; scan(c) }" @close="camera = false" />
</template>
