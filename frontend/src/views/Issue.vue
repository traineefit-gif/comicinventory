<script setup>
import { useLoader } from '@/composables/useLoader.js'
import ErrorState from '@/components/ErrorState.vue'
import IssueOptions from '@/components/IssueOptions.vue'
import { ISSUE_CHANNELS } from '@/utils/issueChannel.js'
import { validPrice } from '@/utils/validation.js'
import { computed, onBeforeUnmount, onMounted, reactive, ref } from 'vue'
import { RouterLink, useRoute, useRouter } from 'vue-router'
import { api } from '@/api'
import { t } from '@/i18n'
import { localized } from '@/utils/lang.js'
import { search } from '@/stores/search.js'
import { fmtDateTime, num } from '@/utils/format.js'
import { useBookScanner, normIsbn, ISBN_RE } from '@/composables/useBookScanner.js'
import { useItemSearch } from '@/composables/useItemSearch.js'
import Cover from '@/components/Cover.vue'
import Icon from '@/components/Icon.vue'
import StatusBadge from '@/components/StatusBadge.vue'
import ReceiveStart from '@/components/ReceiveStart.vue'

const MAX_QTY = 9999
const NOTE_MAX = 100
const INP = 'h-10 w-full rounded-xl border border-line bg-surface px-3 text-sm font-medium focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary/30'

const money = (n) => Number(n).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })
const bookName = (title, volume) => title + (volume != null && volume !== '' ? ` · ${t('book.volume')} ${volume}` : '')

const cur = ref(null) // { status: 'loading' | 'ready', key (ISBN or { id }), book?, shelves? }
const busy = ref(false)
const msg = reactive({ text: '', tone: 'ok' })
const form = reactive({ qty: 1, price: '', purpose: 'sale', channel: '', note: '', shelf: '' })
const say = (text = '', tone = 'ok') => { msg.text = text; msg.tone = tone }
const msgClass = computed(() => ({ ok: 'bg-success/15 text-success', warn: 'bg-warning/15 text-warning', err: 'bg-danger-soft text-danger' }[msg.tone]))

const book = computed(() => cur.value?.book)
const shelves = computed(() => cur.value?.shelves ?? [])
// copies not on a shelf yet have location_id null; they are picked with the value 'none'
const shelfKey = (s) => String(s.location_id ?? 'none')
const shelf = computed(() => shelves.value.find((s) => shelfKey(s) === String(form.shelf)))
const maxQty = computed(() => Math.min(MAX_QTY, shelf.value?.quantity ?? 0))
const title = computed(() => (book.value ? localized(book.value, 'title') : ''))
const author = computed(() => (book.value ? localized(book.value, 'author') : ''))

// ---------- lookup ----------
let lookupCtrl = null
async function scan(raw) {
  const isbn = normIsbn(raw)
  if (!isbn) return
  if (!ISBN_RE.test(isbn)) return say(t('rc.invalid'), 'err')
  load(isbn)
}
async function load(key, preset = null) {
  say()
  lookupCtrl?.abort()
  lookupCtrl = new AbortController()
  cur.value = { status: 'loading', key }
  try {
    const r = await api.bookShelves(key, lookupCtrl.signal)
    if (!r.shelves.length) { cur.value = null; return say(t('is.noStock'), 'warn') }
    Object.assign(form, { qty: 1, price: r.book.price ?? '', purpose: 'sale', channel: '', note: '', shelf: shelfKey(r.shelves[0]), ...preset })
    cur.value = { status: 'ready', key, book: r.book, shelves: r.shelves }
  } catch (e) {
    if (e.name === 'AbortError') return
    cur.value = null
    say(e.status === 404 ? t('is.notFound') : t('state.errorBody'), e.status === 404 ? 'warn' : 'err')
  }
}

// ---------- search results ----------
const { found, state: foundState } = useItemSearch('books')
function choose(b) { search.value = ''; if (b.isbn) scan(b.isbn); else load({ id: b.id }) }
useBookScanner(scan)
// ---------- form ----------
const stepQty = (d) => { form.qty = Math.min(maxQty.value, Math.max(1, (+form.qty || 1) + d)) }
const onShelf = () => { form.qty = Math.min(+form.qty || 1, maxQty.value || 1) }

async function confirm() {
  if (busy.value || cur.value?.status !== 'ready') return
  const qty = Number(form.qty), price = parseFloat(form.price)
  if (!Number.isInteger(qty) || qty < 1 || qty > 9999) return say(t('rc.qtyRequired'), 'err')
  if (qty > maxQty.value) return say(t('is.tooMany', { n: maxQty.value }), 'err')
  if (!validPrice(form.price)) return say(t('is.priceReq'), 'err')
  busy.value = true
  say()
  try {
    await api.issueBook({ isbn: cur.value.book.isbn, book_id: cur.value.book.id, quantity: qty, unit_price: price, purpose: form.purpose, issue_channel: form.channel || null, note: form.note.trim(), location_id: form.shelf })
    say(t('is.done', { name: bookName(title.value, book.value.volume), n: qty }), 'ok')
    cur.value = null
    loadRecent()
  } catch (e) {
    say(e.status === 409 ? t('is.tooMany', { n: maxQty.value }) : t('form.saveError'), 'err')
    if (e.status === 409) load(cur.value.key) // stock changed meanwhile: reload it
  } finally { busy.value = false }
}

// ---------- recent issues ----------
const { data: recent, status: recentStatus, load: loadRecent } = useLoader(signal =>
  api.recentIssues(5, signal))

const startScan = computed(() => ({ badge: 'ISBN', title: t('rc.startIsbnTitle'), icon: 'barcode', placeholder: t('rc.typeIsbnPh'), button: t('rc.startScanBook'), check: t('rc.check'), cameraMode: 'book' }))
// opened from a Shopee order: /books/issue?book=<id>&price=<unit price>&order=<order number>
const route = useRoute()
const router = useRouter()
function fromLink() {
  const id = String(route.query.book ?? '')
  if (!/^\d{1,18}$/.test(id)) return
  const price = Number(route.query.price)
  const order = String(route.query.order ?? '').replace(/[^0-9A-Z]/g, '').slice(0, 20)
  load({ id }, {
    channel: 'shopee',
    ...(Number.isFinite(price) && price >= 0 && { price: String(price) }),
    ...(order && { note: ('Shopee ' + order).slice(0, NOTE_MAX) }),
  })
  router.replace({ query: {} }) // a reload should not open it again
}
onMounted(() => { loadRecent(); fromLink() })
onBeforeUnmount(() => lookupCtrl?.abort())
</script>

<template>
  <div class="flex flex-wrap items-start gap-3">
    <span class="mt-0.5 text-primary"><Icon name="scan" :size="40" :sw="2.2" /></span>
    <div class="min-w-0 flex-1">
      <h1 class="text-2xl font-bold">{{ t('nav.issue') }}</h1>
    </div>
  </div>
  <ReceiveStart :scan="startScan" @code="scan" />
  <p v-if="msg.text" role="status" aria-live="polite" class="rounded-xl px-4 py-3 text-sm font-medium" :class="msgClass">{{ msg.text }}</p>

  <section v-if="search && foundState !== 'idle'" class="card p-4">
    <div v-if="foundState === 'loading'" role="status" :aria-label="t('state.loading')" class="space-y-2"><div class="skeleton h-12"></div><div class="skeleton h-12"></div></div>
    <p v-else-if="foundState === 'error'" role="alert" class="text-danger">{{ t('state.errorBody') }}</p>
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
            <div class="flex gap-2"><dt class="w-20 shrink-0 text-ink/60">ISBN</dt><dd>{{ book.isbn || '–' }}</dd></div>
            <div v-if="book.publisher" class="flex gap-2"><dt class="w-20 shrink-0 text-ink/60">{{ t('detail.publisher') }}</dt><dd>{{ book.publisher }}</dd></div>
          </dl>
        </div>
      </div>
      <div class="space-y-2 border-t border-line pt-4">
        <p class="flex flex-wrap items-center gap-2 text-sm"><Icon name="box" :size="18" class="text-primary" />{{ t('is.remaining') }}<StatusBadge :status="book.status" /></p>
        <p class="text-3xl font-bold text-primary">{{ num(book.quantity) }} <span class="text-xl">{{ t('unit.books') }}</span></p>
        <p class="flex flex-wrap items-center gap-2 text-sm"><Icon name="shelf" :size="18" class="text-primary" />{{ t('is.shelfNow') }}
          <span v-for="s in shelves" :key="shelfKey(s)" class="rounded-full bg-secondary px-3 py-1 text-xs font-semibold text-primary">{{ s.code || t('detail.noLocation') }}<template v-if="s.zone"> · {{ s.zone }}</template> ({{ s.quantity }})</span>
        </p>
      </div>
    </section>

    <!-- issue form -->
    <form class="card space-y-4 p-5" novalidate @submit.prevent="confirm">
      <h2 class="flex items-center gap-2 font-bold"><Icon name="box" :size="20" class="text-primary" />{{ t('is.detail') }}</h2>

      <label v-if="shelves.length > 1" class="block text-sm font-medium">{{ t('is.fromShelf') }}
        <select v-model="form.shelf" :class="[INP, 'mt-1.5']" @change="onShelf"><option v-for="s in shelves" :key="shelfKey(s)" :value="shelfKey(s)">{{ s.code || t('detail.noLocation') }} ({{ s.quantity }})</option></select>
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

      <IssueOptions v-model:purpose="form.purpose" v-model:channel="form.channel" />

      <label class="block text-sm font-medium">{{ t('is.note') }}
        <input v-model="form.note" :maxlength="NOTE_MAX" :placeholder="t('is.notePh')" :class="[INP, 'mt-1.5']">
        <span class="mt-1 block text-right text-xs font-normal text-ink/60">{{ form.note.length }} / {{ NOTE_MAX }}</span>
      </label>

      <div class="flex justify-end"><button type="submit" class="btn btn-primary !min-h-11 gap-2 px-6" :disabled="busy"><Icon name="check" :size="18" :sw="2.5" />{{ busy ? t('is.saving') : t('is.confirm') }}</button></div>
    </form>
  </div>

  <!-- recent issues -->
  <section class="card p-5" :aria-label="t('is.recent')">
    <div class="mb-3 flex items-center gap-3">
      <span class="text-primary"><Icon name="history" :size="24" /></span>
      <h2 class="flex-1 text-base font-bold">{{ t('is.recent') }}</h2>
      <RouterLink to="/movements" class="hidden items-center gap-1 text-sm font-semibold text-primary hover:underline sm:flex">{{ t('rc.viewAll') }}<Icon name="chevronRight" :size="16" /></RouterLink>
      <button type="button" class="btn gap-1.5 !rounded-full !min-h-9 !px-3.5 !text-[13px]" :disabled="recentStatus === 'loading'" @click="loadRecent()"><Icon name="refresh" :size="16" class="text-primary" />{{ t('rc.refresh') }}</button>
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
            <td class="px-3 py-2.5"><span class="flex items-center gap-2"><Cover :src="r.cover_url" :title="localized(r, 'title')" :volume="r.volume_label" class="h-11 w-8 shrink-0 rounded-md" /><span class="font-medium">{{ bookName(localized(r, 'title'), r.volume_label) }}</span></span></td>
            <td class="whitespace-nowrap px-3 py-2.5"><span class="rounded-full bg-danger/12 px-3 py-1 font-semibold text-danger">−{{ num(r.quantity) }}</span></td>
            <td class="whitespace-nowrap px-3 py-2.5">{{ r.unit_price != null ? `${money(r.unit_price)} ${t('is.baht')}` : '–' }}</td>
            <td class="whitespace-nowrap px-3 py-2.5">{{ ISSUE_CHANNELS[r.issue_channel] ?? '–' }}</td>
            <td class="whitespace-nowrap px-3 py-2.5">{{ r.operator || '–' }}</td>
          </tr>
        </tbody>
      </table>
    </div>
  </section>

</template>
