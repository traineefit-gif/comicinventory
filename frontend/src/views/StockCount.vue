<script setup>
import { computed, nextTick, reactive, ref, watch } from 'vue'
import { api } from '@/api'
import { t } from '@/i18n'
import { localized } from '@/utils/lang.js'
import { num } from '@/utils/format.js'
import { useBookScanner, ISBN_RE, normIsbn } from '@/composables/useBookScanner.js'
import { useListPage } from '@/composables/useListPage.js'
import CameraScanner from '@/components/CameraScanner.vue'
import Cover from '@/components/Cover.vue'
import EmptyState from '@/components/EmptyState.vue'
import ErrorState from '@/components/ErrorState.vue'
import Icon from '@/components/Icon.vue'
import Pager from '@/components/Pager.vue'
import StatusBadge from '@/components/StatusBadge.vue'
import StatusTabs from '@/components/StatusTabs.vue'

// Stock count (นับสต็อก): find a book (scan, search or the "not counted" list), type how many copies are really there, save.
// The first count of a book only records the number; a later count that differs is logged as a receive / issue.
const TABS = [['not_counted', 'tab.notCounted', 'muted'], ['all', 'tab.all', 'primary'], ['in_stock', 'tab.in', 'success'], ['low_stock', 'tab.low', 'warning'], ['out_of_stock', 'tab.out', 'danger']]
const search = ref('')
const list = useListPage({ fetcher: (p, signal) => api.list('books', p, signal), limit: 20, sort: 'title', viewKey: 'view:count', status: 'not_counted', searchTerm: search })

const name = (b) => localized(b, 'title') + (b.volume_label || b.volume != null ? ` · ${t('book.volume')} ${b.volume_label || b.volume}` : '')
const counts = list.counts
const progress = computed(() => (counts.value?.all ? Math.round(((counts.value.all - counts.value.not_counted) / counts.value.all) * 100) : 0))

// what was typed / saved per book id: { value, busy, error, saved: { before, after } }
const rows = reactive({})
const row = (b) => (rows[b.id] ??= { value: '', fromScan: false, busy: false, error: '', saved: null })
const session = ref([]) // counted on this visit, newest first: { id, name, before, after }
const sessionDiff = computed(() => session.value.filter((s) => s.before != null && s.before !== s.after).length)
const MAX_COUNT = 99999
const validTotal = value => value !== '' && Number.isInteger(Number(value)) && Number(value) >= 0 && Number(value) <= MAX_COUNT

function restoreSystemCount(b) {
  const draft = row(b)
  draft.value = b.quantity
  draft.error = ''
}

function changeLabel(before, after) {
  const delta = Number(after) - before
  return delta > 0 ? '+' + num(delta) : delta < 0 ? '−' + num(-delta) : t('ct.same')
}

function adjust(b, change) {
  const draft = row(b)
  if (draft.busy) return
  const current = draft.value === '' ? b.quantity ?? 0 : Number(draft.value)
  draft.value = Math.max(0, Math.min(MAX_COUNT, Math.trunc(current || 0) + change))
  draft.error = ''
}

async function save(b) {
  const r = row(b)
  if (r.busy) return
  const n = Number(r.value)
  if (!validTotal(r.value)) { r.error = t('ct.invalidTotal'); return }
  r.busy = true
  r.error = ''
  try {
    const res = await api.countBook(b.id, n, { onlyIfUncounted: r.fromScan && b.quantity == null })
    r.saved = { before: res.before, after: res.after }
    r.fromScan = false
    // keep the row where it is (the list is not reloaded) and move it to its new tab in the counts
    const c = counts.value
    if (c && b.status !== res.book.status) { c[b.status] = Math.max(0, (c[b.status] ?? 0) - 1); c[res.book.status] = (c[res.book.status] ?? 0) + 1 }
    Object.assign(b, { quantity: res.book.quantity, status: res.book.status })
    session.value = [{ id: b.id, name: name(b), before: res.before, after: res.after }, ...session.value.filter((s) => s.id !== b.id)]
    focusNext(b)
  } catch (e) {
    if (e.status === 409 && r.fromScan) {
      r.fromScan = false
      r.value = ''
      r.error = t('ct.countChanged')
      list.setStatus('all')
    } else if (!e.status || [502, 503, 504].includes(e.status)) {
      r.error = t('ct.confirmUnavailable')
    } else {
      r.error = t('form.saveError')
    }
  } finally { r.busy = false }
}
const diffText = (s) => (s.before == null ? t('ct.firstCount') : s.after === s.before ? t('ct.same') : (s.after > s.before ? '+' : '−') + Math.abs(s.after - s.before))
const diffClass = (s) => (s.before == null || s.after === s.before ? 'bg-secondary text-primary' : s.after > s.before ? 'bg-success/15 text-success' : 'bg-danger-soft text-danger')

// keyboard flow: Enter saves and moves to the next row
const inputs = {}
const setInput = (id) => (el) => { if (el) inputs[id] = el; else delete inputs[id] }
function focusNext(b) {
  const items = list.items.value
  const i = items.findIndex((x) => x.id === b.id)
  const next = items.slice(i + 1).find((x) => !row(x).saved)
  if (next) inputs[next.id]?.focus()
}

const pendingScan = ref(null)
// one scan = one copy, from a USB scanner or the camera button
function onScan(raw) {
  const isbn = normIsbn(raw)
  if (!ISBN_RE.test(isbn)) return
  search.value = isbn
  const quantity = pendingScan.value?.isbn === isbn ? pendingScan.value.quantity + 1 : 1
  pendingScan.value = { isbn, quantity }
}
useBookScanner(onScan)

// ISBN typed by hand, for a book whose barcode cannot be read: counts like one scan
const typed = ref('')
const typedError = ref('')
function submitTyped(add) {
  const isbn = normIsbn(typed.value)
  if (!ISBN_RE.test(isbn)) { typedError.value = t('rc.invalid'); return }
  typedError.value = ''
  typed.value = ''
  add(isbn)
}

// ---------- continuous camera count ----------
// The camera stays open. Each scan adds one copy to a tally per ISBN (newest first); "save all" records each tally
// as that book's counted total, the same as typing the number in its row and pressing save.
const cameraOpen = ref(false)
const tally = ref([]) // { isbn, count, state: 'loading' | 'ok' | 'missing' | 'error', book, busy, error }
const pending = computed(() => tally.value.filter((e) => e.state === 'ok'))
async function resolve(entry) {
  entry.state = 'loading'
  try {
    entry.book = (await api.bookShelves(entry.isbn)).book
    entry.state = 'ok'
  } catch (e) { entry.state = e.status === 404 ? 'missing' : 'error' }
}
function tallyAdd(raw) {
  const isbn = normIsbn(raw)
  if (!ISBN_RE.test(isbn)) return
  const found = tally.value.find((e) => e.isbn === isbn)
  if (found) {
    found.count = Math.min(MAX_COUNT, found.count + 1)
    tally.value = [found, ...tally.value.filter((e) => e !== found)]
    if (found.state === 'error') resolve(found)
    return
  }
  const entry = reactive({ isbn, count: 1, state: 'loading', book: null, busy: false, error: '' })
  tally.value = [entry, ...tally.value]
  resolve(entry)
}
const tallyStep = (entry, d) => { entry.count = Math.max(0, Math.min(MAX_COUNT, entry.count + d)); entry.error = '' }
const tallyDrop = (entry) => { tally.value = tally.value.filter((e) => e !== entry) }
const savingAll = ref(false)
async function saveTally() {
  if (savingAll.value) return
  savingAll.value = true
  for (const entry of pending.value) {
    if (entry.busy) continue
    entry.busy = true
    entry.error = ''
    const b = entry.book
    try {
      // a book first counted meanwhile by someone else is not overwritten by this tally
      const res = await api.countBook(b.id, entry.count, { onlyIfUncounted: b.quantity == null })
      const c = counts.value
      if (c && b.status !== res.book.status) { c[b.status] = Math.max(0, (c[b.status] ?? 0) - 1); c[res.book.status] = (c[res.book.status] ?? 0) + 1 }
      const shown = list.items.value.find((x) => x.id === b.id)
      if (shown) { Object.assign(shown, { quantity: res.book.quantity, status: res.book.status }); row(shown).saved = { before: res.before, after: res.after } }
      session.value = [{ id: b.id, name: name(b), before: res.before, after: res.after }, ...session.value.filter((s) => s.id !== b.id)]
      tallyDrop(entry)
    } catch (e) {
      if (e.status === 409) resolve(entry) // reload the book's new total, so the next save is a recount
      entry.error = e.status === 409 ? t('ct.countChanged') : !e.status || [502, 503, 504].includes(e.status) ? t('ct.confirmUnavailable') : t('form.saveError')
    } finally { entry.busy = false }
  }
  savingAll.value = false
}
watch([list.items, list.state, pendingScan], async ([items, status, scan]) => {
  if (!scan || status !== 'ok' || search.value !== scan.isbn) return
  const book = items.find(item => item.isbn === scan.isbn)
  if (!book && list.status.value !== 'all') {
    list.setStatus('all')
    return
  }
  pendingScan.value = null
  if (!book) return

  const draft = row(book)
  if (!draft.busy) {
    draft.value = Math.max(0, Math.min(MAX_COUNT, Math.trunc(Number(draft.value) || 0) + scan.quantity))
    draft.fromScan = true
    draft.error = ''
    await nextTick()
    inputs[book.id]?.closest('li')?.focus()
  }
})
watch(search, value => {
  if (pendingScan.value && pendingScan.value.isbn !== value) pendingScan.value = null
})
const INP = 'h-10 w-16 rounded-xl border border-line bg-surface px-1 text-center text-base font-bold focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary/30'
</script>

<template>
  <div>
    <h1 class="flex items-center gap-2 text-2xl font-bold"><Icon name="clipboard" :size="28" />{{ t('nav.count') }}</h1>
    <p class="mt-1 text-sm text-ink/70">{{ t('ct.subtitle') }}</p>
  </div>

  <!-- progress -->
  <section class="card grid gap-4 p-5 sm:grid-cols-[1fr_auto] sm:items-center">
    <div>
      <p class="flex items-baseline justify-between gap-2 text-sm text-ink/70">
        <span>{{ t('ct.progress') }}</span>
        <span v-if="counts"><b class="text-lg text-ink">{{ num(counts.all - counts.not_counted) }}</b> / {{ num(counts.all) }} {{ t('unit.items') }} ({{ progress }}%)</span>
      </p>
      <div class="mt-2 h-3 overflow-hidden rounded-full bg-secondary" role="progressbar" :aria-valuenow="progress" aria-valuemin="0" aria-valuemax="100" :aria-label="t('ct.progress')">
        <div class="h-full rounded-full bg-primary transition-all" :style="{ width: progress + '%' }"></div>
      </div>
      <p v-if="counts" class="mt-2 text-xs text-ink/60">{{ t('ct.left', { n: num(counts.not_counted) }) }}</p>
    </div>
    <div class="flex gap-3 text-center">
      <div class="rounded-2xl border border-line px-4 py-2"><p class="text-2xl font-bold">{{ session.length }}</p><p class="text-xs text-ink/60">{{ t('ct.thisSession') }}</p></div>
      <div class="rounded-2xl border border-line px-4 py-2"><p class="text-2xl font-bold" :class="sessionDiff ? 'text-warning' : ''">{{ sessionDiff }}</p><p class="text-xs text-ink/60">{{ t('ct.withDiff') }}</p></div>
    </div>
  </section>

  <div class="flex flex-wrap items-start gap-3">
    <button type="button" class="btn btn-primary gap-2 !px-4 max-sm:min-h-12 max-sm:w-full" @click="cameraOpen = true">
      <Icon name="barcode" :size="18" />{{ t('cam.btn') }}
      <span v-if="pending.length" class="rounded-full bg-white/25 px-2 text-xs">{{ t('ct.tallyWaiting', { n: pending.length }) }}</span>
    </button>
    <form class="flex min-w-0 flex-col gap-1 max-sm:w-full" @submit.prevent="submitTyped(onScan)">
      <div class="flex gap-2">
        <input v-model="typed" inputmode="numeric" maxlength="20" :placeholder="t('ct.typeIsbn')" :aria-label="t('ct.typeIsbn')" :aria-invalid="!!typedError"
          class="h-10 w-56 min-w-0 rounded-xl max-sm:h-11 max-sm:flex-1 border border-line bg-surface px-3 text-sm focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary/30">
        <button type="submit" class="btn gap-1.5 !px-3 max-sm:min-h-11"><Icon name="plus" :size="16" />{{ t('ct.addIsbn') }}</button>
      </div>
      <p v-if="typedError && !cameraOpen" role="alert" class="text-xs text-danger">{{ typedError }}</p>
    </form>
    <p class="flex min-w-0 flex-1 basis-64 items-center gap-2 self-center text-sm text-ink/70"><Icon name="scan" :size="18" class="shrink-0 text-primary" />{{ t('ct.scanHowTo') }}</p>
  </div>

  <CameraScanner v-if="cameraOpen" mode="book" continuous @detect="tallyAdd" @close="cameraOpen = false">
    <div class="space-y-2 border-t border-line pt-3">
      <form class="flex gap-2" @submit.prevent="submitTyped(tallyAdd)">
        <input v-model="typed" inputmode="numeric" maxlength="20" :placeholder="t('ct.typeIsbn')" :aria-label="t('ct.typeIsbn')"
          class="h-9 min-w-0 flex-1 rounded-lg border border-line bg-surface px-3 text-sm focus:border-primary focus:outline-none max-sm:h-11 max-sm:text-base">
        <button type="submit" class="btn !min-h-9 gap-1 !px-3 text-sm max-sm:!min-h-11"><Icon name="plus" :size="15" />{{ t('ct.addIsbn') }}</button>
      </form>
      <p v-if="typedError" role="alert" class="text-xs text-danger">{{ typedError }}</p>
      <p v-if="!tally.length" class="py-2 text-center text-sm text-ink/60">{{ t('ct.tallyEmpty') }}</p>
      <ul v-else class="space-y-1.5 sm:max-h-56 sm:overflow-y-auto sm:pr-1" aria-live="polite">
        <li v-for="e in tally" :key="e.isbn" class="flex items-center gap-2 rounded-lg border border-line px-2.5 py-1.5 text-sm max-sm:py-2">
          <Cover v-if="e.state === 'ok'" :src="e.book.cover_url" :title="name(e.book)" :volume="e.book.volume" class="h-14 w-10 shrink-0 rounded-md max-sm:h-16 max-sm:w-12" />
          <div v-else class="h-14 w-10 shrink-0 rounded-md bg-secondary/60 max-sm:h-16 max-sm:w-12" :class="{ 'skeleton': e.state === 'loading' }" aria-hidden="true"></div>
          <div class="min-w-0 flex-1">
            <p class="truncate font-semibold">
              <template v-if="e.state === 'ok'">{{ name(e.book) }}</template>
              <template v-else-if="e.state === 'loading'">{{ t('state.loading') }}</template>
              <span v-else class="text-warning">{{ t(e.state === 'missing' ? 'ct.tallyMissing' : 'state.errorBody') }}</span>
            </p>
            <p class="text-xs text-ink/60">ISBN {{ e.isbn }}<template v-if="e.state === 'ok'"> · {{ t('ct.inSystem') }} {{ e.book.quantity ?? t('status.notCounted') }}</template></p>
            <p v-if="e.error" class="text-xs text-danger">{{ e.error }}</p>
          </div>
          <template v-if="e.state === 'ok'">
            <button type="button" class="grid size-7 place-items-center rounded-md max-sm:size-10 border border-line" :aria-label="'−1 ' + e.isbn" :disabled="e.busy" @click="tallyStep(e, -1)"><Icon name="minus" :size="14" /></button>
            <span class="w-8 text-center text-base font-bold tabular-nums">{{ e.count }}</span>
            <button type="button" class="grid size-7 place-items-center rounded-md max-sm:size-10 border border-line" :aria-label="'+1 ' + e.isbn" :disabled="e.busy" @click="tallyStep(e, 1)"><Icon name="plus" :size="14" /></button>
          </template>
          <button type="button" class="grid size-7 place-items-center rounded-md max-sm:size-10 text-ink/50 hover:text-danger" :aria-label="t('action.delete') + ' ' + e.isbn" :disabled="e.busy" @click="tallyDrop(e)"><Icon name="x" :size="14" /></button>
        </li>
      </ul>
      <button v-if="pending.length" type="button" class="btn btn-primary w-full gap-2 max-sm:min-h-12" :disabled="savingAll" @click="saveTally">
        <Icon name="check" :size="16" />{{ t('ct.tallySave', { n: pending.length }) }}
      </button>
    </div>
  </CameraScanner>

  <!-- min-w-0: a long book title must truncate, not widen the column past the screen -->
  <div class="grid items-start gap-5 lg:grid-cols-3">
    <div class="min-w-0 space-y-4 lg:col-span-2">
      <StatusTabs :model-value="list.status.value" :counts="counts" :defs="TABS" @update:model-value="list.setStatus" />

      <div v-if="list.state.value === 'loading'" role="status" :aria-label="t('state.loading')" class="space-y-2"><div v-for="i in 5" :key="i" class="skeleton h-20"></div></div>
      <ErrorState v-else-if="list.state.value === 'error'" @retry="list.reload" />
      <EmptyState v-else-if="!list.items.value.length" :searching="!!search || list.status.value !== 'not_counted'" @clear="search = ''; list.setStatus('not_counted')" />
      <template v-else>
        <ul class="space-y-2">
          <li v-for="b in list.items.value" :key="b.id" tabindex="-1" class="card flex flex-wrap items-center gap-3 p-3" :class="row(b).fromScan ? 'ring-1 ring-primary' : row(b).saved ? 'border border-success/40' : ''">
            <Cover :src="b.cover_url" :title="localized(b, 'title')" :volume="b.volume" class="h-16 w-12 shrink-0 rounded-md" />
            <div class="min-w-0 flex-1 basis-40">
              <p class="truncate font-semibold" :title="name(b)">{{ name(b) }}</p>
              <p class="text-xs text-ink/60">ISBN {{ b.isbn || '–' }}<template v-if="b.location_code"> · {{ b.location_code }}</template></p>
              <p class="mt-1 flex flex-wrap items-center gap-2 text-xs">
                <StatusBadge :status="b.status" />
                <span class="text-ink/70">{{ t('ct.inSystem') }}: <b>{{ b.quantity == null ? t('status.notCounted') : `${b.quantity} ${t('unit.books')}` }}</b></span>
                <span v-if="row(b).saved" class="rounded-full px-2 py-0.5 font-semibold" :class="diffClass(row(b).saved)">{{ t('ct.saved') }} · {{ diffText(row(b).saved) }}</span>
              </p>
            </div>
            <form class="flex items-center gap-2 max-sm:w-full max-sm:justify-end" novalidate @submit.prevent="save(b)">
              <label class="sr-only" :for="'cnt-' + b.id">{{ t('ct.counted') }} {{ name(b) }}</label>
              <button type="button" class="btn !min-h-10 w-9 !px-0" :aria-label="t('rc.dec')" :disabled="row(b).busy || Number(row(b).value === '' ? b.quantity : row(b).value) <= 0" @click="adjust(b, -1)"><Icon name="minus" :size="16" /></button>
              <input :id="'cnt-' + b.id" :ref="setInput(b.id)" v-model.number="row(b).value" :disabled="row(b).busy" type="number" min="0" :max="MAX_COUNT" step="1" inputmode="numeric" placeholder="—" :class="INP">
              <button type="button" class="btn !min-h-10 w-9 !px-0" :aria-label="t('rc.inc')" :disabled="row(b).busy || Number(row(b).value === '' ? b.quantity : row(b).value) >= MAX_COUNT" @click="adjust(b, 1)"><Icon name="plus" :size="16" /></button>
              <button type="submit" class="btn btn-primary !min-h-10 !px-3 !text-[13px]" :disabled="row(b).busy">{{ t(row(b).fromScan ? 'ct.confirmScan' : 'form.save') }}</button>
            </form>
            <div v-if="b.quantity != null && validTotal(row(b).value) && Number(row(b).value) !== b.quantity" class="flex w-full flex-wrap items-center gap-x-3 gap-y-1 text-sm">
              <p class="font-medium text-primary" aria-live="polite">
                {{ t('ct.previewChange', { before: num(b.quantity), after: num(row(b).value), change: changeLabel(b.quantity, row(b).value) }) }}
              </p>
              <button type="button" class="text-xs font-semibold text-ink/80 underline" :disabled="row(b).busy" @click="restoreSystemCount(b)">{{ t('ct.useSystemCount') }}</button>
            </div>
            <p v-else-if="row(b).fromScan" class="w-full text-sm font-medium text-primary" role="status">{{ t('ct.reviewScan') }}</p>
            <p v-if="row(b).error" role="alert" class="w-full text-right text-xs font-medium text-danger">{{ row(b).error }}</p>
          </li>
        </ul>
        <Pager :page="list.page.value" :pages="list.pages.value" @go="list.setPage" />
      </template>
    </div>

    <!-- counted on this visit -->
    <aside class="card min-w-0 p-4 lg:sticky lg:top-4">
      <h2 class="mb-3 flex items-center gap-2 font-bold"><Icon name="history" :size="18" class="text-primary" />{{ t('ct.sessionTitle') }}</h2>
      <p v-if="!session.length" class="py-6 text-center text-sm text-ink/60">{{ t('ct.sessionEmpty') }}</p>
      <ul v-else class="max-h-[60vh] divide-y divide-line overflow-y-auto">
        <li v-for="s in session" :key="s.id" class="flex items-center gap-2 py-2 text-sm">
          <span class="min-w-0 flex-1 truncate" :title="s.name">{{ s.name }}</span>
          <span class="shrink-0 text-ink/70">{{ s.before ?? '–' }} → <b class="text-ink">{{ s.after }}</b></span>
          <span class="shrink-0 rounded-full px-2 py-0.5 text-xs font-semibold" :class="diffClass(s)">{{ diffText(s) }}</span>
        </li>
      </ul>
    </aside>
  </div>
</template>
