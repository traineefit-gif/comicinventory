<script setup>
import { computed, nextTick, onBeforeUnmount, ref, watch } from 'vue'
import { api } from '@/api'
import CameraScanner from '@/components/CameraScanner.vue'
import ConfirmDialog from '@/components/ConfirmDialog.vue'
import Cover from '@/components/Cover.vue'
import Icon from '@/components/Icon.vue'
import PageBanner from '@/components/PageBanner.vue'
import { useBookScanner, ISBN_RE, normIsbn } from '@/composables/useBookScanner.js'
import { useItemSearch } from '@/composables/useItemSearch.js'
import { t } from '@/i18n'
import { localized } from '@/utils/lang.js'

const shelves = ref([])
const shelfId = ref('')
const destination = computed(() => shelves.value.find(shelf => String(shelf.id) === shelfId.value))
const rows = ref([])
const units = computed(() => rows.value.reduce((total, row) => total + (Number(row.quantity) || 0), 0))
const shelfCode = ref('')
const shelfInput = ref(null)
const shelfError = ref('')
const normalizeShelfCode = value => value.trim().replace(/^shelf:\s*/i, '').toUpperCase()
const matchingShelves = computed(() => {
  const query = normalizeShelfCode(shelfCode.value)
  return shelves.value.filter(shelf => shelf.code.toUpperCase().includes(query))
})
const isbn = ref('')
const bookInput = ref(null)
const camera = ref('')
const loading = ref(true)
const lookup = ref(false)
const saving = ref(false)
const confirmCount = ref(false)
const shelfLocked = computed(() => !!rows.value.length || lookup.value || saving.value)
const error = ref(null)
const lastScanned = ref(null)
const bookQueue = []
const success = ref(null)
const ctrl = new AbortController()
const { found, state, reset } = useItemSearch('books')
const valid = computed(() => rows.value.length && rows.value.every(row =>
  Number.isInteger(row.quantity) && row.quantity >= 1 && row.quantity <= 9999))
const canTransfer = computed(() => rows.value.every(row => row.quantity <= row.available))

async function loadShelves() {
  loading.value = true
  shelfError.value = ''
  try {
    shelves.value = await api.activeLocations(ctrl.signal)
  } catch {
    if (!ctrl.signal.aborted) shelfError.value = 'sh.loadFailed'
  } finally { loading.value = false }
}
loadShelves()
onBeforeUnmount(() => ctrl.abort())

watch(shelfId, () => {
  lastScanned.value = null
  error.value = null
  shelfError.value = ''
  success.value = null
  shelfCode.value = ''
  nextTick(() => {
    if (destination.value) bookInput.value?.focus()
    else shelfInput.value?.focus()
  })
})

function scanShelf(raw = shelfCode.value) {
  if (loading.value || shelfError.value === 'sh.loadFailed' || shelfLocked.value) return
  const code = normalizeShelfCode(raw)
  if (!code) return
  const match = shelves.value.find(shelf => shelf.code.toUpperCase() === code)
  if (!match) {
    shelfError.value = 'sh.shelfMissing'
    return
  }
  chooseShelf(match)
}

function chooseShelf(shelf) {
  if (shelfLocked.value) return
  shelfError.value = ''
  shelfId.value = String(shelf.id)
}

async function resolveBook(key) {
  try {
    const { book, shelves: stock } = await api.bookShelves(key, ctrl.signal)
    if (ctrl.signal.aborted) return {}
    const available = stock.find(shelf => shelf.location_id === null)?.quantity ?? 0
    const onShelf = stock.find(shelf => String(shelf.location_id) === shelfId.value)?.quantity ?? 0
    const row = rows.value.find(row => row.book.id === book.id)
    if (row) {
      row.available = available
      row.onShelf = onShelf
      const quantity = Number(row.quantity) || 0
      if (quantity >= 9999) return { message: 'sh.copyLimit' }
      row.quantity = quantity + 1
      return { row }
    }
    if (rows.value.length >= 200) return { message: 'sh.batchLimit' }
    rows.value.push({ book, available, onShelf, quantity: 1 })
    return { row: rows.value.at(-1) }
  } catch (e) {
    return { message: e.status === 404 ? 'sh.bookMissing' : 'state.errorBody' }
  }
}

async function addBook(key, scanned = false) {
  if (!destination.value || saving.value || (lookup.value && !scanned)) return
  bookQueue.push({ key, scanned })
  if (lookup.value) return
  lookup.value = true
  success.value = null
  try {
    while (bookQueue.length && !ctrl.signal.aborted) {
      const entry = bookQueue.shift()
      if (!entry.scanned) error.value = null
      const { row, message } = await resolveBook(entry.key)
      if (ctrl.signal.aborted) return
      if (message) {
        error.value = { message, isbn: entry.scanned ? entry.key : null }
      } else if (entry.scanned) {
        lastScanned.value = row
        if (error.value?.isbn === entry.key) error.value = null
      }
    }
  } finally {
    lookup.value = false
    await nextTick()
    if (!camera.value) {
      bookInput.value?.focus()
      bookInput.value?.select()
    }
  }
}

// Scan after scan, like the stock count: each ISBN (typed + Enter, a USB scanner or the camera) is one copy.
// Scans that arrive while an earlier one is still being looked up wait in the queue instead of being dropped.
function scanBook() {
  if (saving.value) return
  const code = normIsbn(isbn.value)
  if (!code) return
  isbn.value = ''
  if (!ISBN_RE.test(code)) { error.value = { message: 'rc.invalid', isbn: code }; return }
  addBook(code, true)
}
// a USB scanner works anywhere on the page, even when the ISBN box does not have the focus
useBookScanner((raw) => {
  const code = normIsbn(raw)
  if (destination.value && !saving.value && ISBN_RE.test(code)) addBook(code, true)
})

function openBookCamera() {
  lastScanned.value = null
  error.value = null
  camera.value = 'book'
}

function onDetect(code) {
  if (camera.value === 'shelf') {
    camera.value = ''
    scanShelf(code)
  } else if (camera.value === 'book') {
    isbn.value = ''
    addBook(code, true)
  }
}

async function submit(mode) {
  if (!destination.value || !valid.value || saving.value || lookup.value) return
  const counted = mode === 'count'
  if (!counted && !canTransfer.value) return
  saving.value = true
  error.value = null
  try {
    const result = await api.shelveBooks({
      location_id: destination.value.id,
      mode,
      items: rows.value.map(({ book, quantity, available, onShelf }) => counted
        ? { book_id: book.id, quantity, expected_on_shelf: onShelf, expected_unassigned: available }
        : { book_id: book.id, quantity }),
    })
    success.value = { ...result, counted }
    rows.value = []
    lastScanned.value = null
    reset()
  } catch (e) {
    error.value = { message: e.status === 409 || e.status === 404 ? 'sh.stockChanged' : 'form.saveError' }
  } finally {
    saving.value = false
    nextTick(() => bookInput.value?.focus())
  }
}
</script>

<template>
  <PageBanner icon="shelf" :title="t('mv.shelve')" :subtitle="t('sh.subtitle')" />

  <div class="grid gap-4 lg:grid-cols-2">
    <section class="card min-w-0 space-y-4 p-4 sm:p-5">
      <h2 class="text-lg font-bold">{{ t('sh.destination') }}</h2>
      <div v-if="destination" class="space-y-3">
        <div class="flex flex-wrap items-center gap-3 rounded-xl border border-primary/20 bg-secondary p-4">
          <span class="grid size-10 shrink-0 place-items-center rounded-xl bg-primary text-white"><Icon name="shelf" :size="22" /></span>
          <div class="min-w-0 flex-1">
            <strong class="block break-words text-xl text-primary">{{ destination.code }}</strong>
            <p v-if="destination.zone" class="text-sm text-ink/70">{{ destination.zone }}</p>
          </div>
          <button type="button" class="btn !min-h-9" :disabled="shelfLocked" @click="shelfId = ''">{{ t('sh.changeShelf') }}</button>
        </div>
        <p v-if="rows.length" class="text-sm text-ink/70">{{ t('sh.shelfLocked') }}</p>
      </div>
      <p v-else-if="loading" role="status" class="text-sm text-ink/70">{{ t('state.loading') }}</p>
      <button v-else-if="shelfError === 'sh.loadFailed'" type="button" class="btn" @click="loadShelves">{{ t('auth.retry') }}</button>
      <template v-else-if="shelves.length">
        <button type="button" class="btn btn-primary w-full gap-2 sm:w-auto" @click="camera = 'shelf'"><Icon name="camera" :size="18" />{{ t('sh.scanShelf') }}</button>
        <form @submit.prevent="scanShelf()">
          <label class="block text-sm font-semibold">
            {{ t('sh.findShelf') }}
            <input ref="shelfInput" v-model="shelfCode" type="text" class="mt-1 block h-11 w-full rounded-xl border border-line bg-surface px-3" :placeholder="t('sh.shelfCode')" maxlength="120" autocomplete="off" @input="shelfError = ''">
          </label>
        </form>
        <ul v-if="matchingShelves.length" class="max-h-44 divide-y divide-line overflow-y-auto rounded-xl border border-line">
          <li v-for="shelf in matchingShelves" :key="shelf.id">
            <button type="button" class="flex w-full items-center gap-3 px-3 py-2.5 text-left hover:bg-secondary focus-visible:bg-secondary" @click="chooseShelf(shelf)">
              <span class="font-semibold">{{ shelf.code }}</span>
              <span class="min-w-0 flex-1 truncate text-sm text-ink/70">{{ shelf.zone }}</span>
              <Icon name="chevronRight" :size="16" class="shrink-0 text-ink/60" />
            </button>
          </li>
        </ul>
        <p v-else-if="!shelfError" class="text-sm text-ink/70">{{ t('sh.noShelves') }}</p>
      </template>
      <p v-else class="text-sm text-ink/70">{{ t('sh.noAvailableShelves') }} <RouterLink to="/locations" class="font-semibold text-primary underline">{{ t('nav.locations') }}</RouterLink></p>
      <p v-if="shelfError" role="alert" class="text-sm text-danger">{{ t(shelfError) }}</p>
    </section>

    <section class="card min-w-0 space-y-3 p-4 sm:p-5">
      <h2 class="text-lg font-bold">{{ t('sh.books') }}</h2>
      <form v-if="destination" class="flex flex-wrap items-end gap-2" @submit.prevent="scanBook()">
        <label class="min-w-0 flex-1 text-sm font-semibold">
          ISBN
          <input ref="bookInput" v-model="isbn" :disabled="!destination || saving" class="mt-1 block h-11 w-full rounded-xl border border-line bg-surface px-3" inputmode="text" placeholder="978…" maxlength="25" autocomplete="off" required>
        </label>
        <button class="btn btn-primary" :disabled="!destination || saving" type="submit">{{ t('sh.add') }}</button>
        <button class="btn" :disabled="!destination || saving" type="button" @click="openBookCamera"><Icon name="camera" :size="16" />{{ t('sh.scanBook') }}</button>
      </form>
      <p class="text-sm text-ink/70">{{ t(destination ? 'sh.searchHint' : 'sh.chooseFirst') }}</p>
      <div v-if="destination && lastScanned && !camera" role="status" class="flex items-center gap-3 rounded-xl border border-success/30 bg-success/10 p-2.5">
        <Cover :src="lastScanned.book.cover_url" :title="localized(lastScanned.book, 'title')" :volume="lastScanned.book.volume" class="h-12 w-9 shrink-0 rounded" />
        <div class="min-w-0 flex-1">
          <p class="text-xs text-ink/70">{{ t('sh.lastScanned') }}</p>
          <p class="break-words font-semibold">{{ localized(lastScanned.book, 'title') }}<span v-if="lastScanned.book.volume_label"> · {{ lastScanned.book.volume_label }}</span></p>
        </div>
        <span class="shrink-0 text-lg font-bold tabular-nums">× {{ lastScanned.quantity }}</span>
      </div>
      <ul v-if="destination && found.length" class="divide-y divide-line">
        <li v-for="book in found" :key="book.id">
          <button type="button" class="block w-full py-2 text-left font-medium text-primary" :disabled="lookup || saving" @click="addBook({ id: book.id }); reset()">{{ localized(book, 'title') }}<span v-if="book.volume_label"> · {{ book.volume_label }}</span></button>
        </li>
      </ul>
      <p v-if="lookup || (destination && state === 'loading')" role="status" class="text-sm">{{ t('state.loading') }}</p>
    </section>
  </div>

  <p v-if="error && camera !== 'book'" role="alert" class="rounded-xl bg-danger-soft p-3 text-danger">
    <span v-if="error.isbn" class="font-semibold">ISBN {{ error.isbn }} · </span>{{ t(error.message) }}
  </p>
  <p v-if="success" role="status" class="rounded-xl bg-success/15 p-3 text-success">{{ t(success.counted ? 'sh.countDone' : 'sh.done', { units: success.units, code: success.code }) }}</p>

  <section class="card space-y-4 p-4 sm:p-5">
    <h2 class="text-lg font-bold">{{ t('sh.pending') }}</h2>
    <p v-if="!rows.length" class="text-sm text-ink/70">{{ t('sh.empty') }}</p>
    <ul v-else class="divide-y divide-line">
      <li v-for="row in rows" :key="row.book.id" class="flex flex-wrap items-center gap-3 py-3">
        <Cover :src="row.book.cover_url" :title="localized(row.book, 'title')" :volume="row.book.volume" class="h-14 w-10 shrink-0 rounded" />
        <div class="min-w-0 flex-1">
          <p class="break-words font-semibold">{{ localized(row.book, 'title') }}<span v-if="row.book.volume_label"> · {{ row.book.volume_label }}</span></p>
          <p class="text-xs text-ink/70">{{ t('sh.onShelf', { n: row.onShelf }) }} · {{ t('sh.available', { n: row.available }) }}</p>
        </div>
        <input v-model.number="row.quantity" :aria-label="t('detail.quantity') + ' ' + localized(row.book, 'title')" :disabled="saving || lookup" type="number" min="1" max="9999" step="1" class="h-10 w-20 rounded-xl border border-line bg-surface px-2">
        <button type="button" class="btn" :disabled="saving || lookup" :aria-label="t('sh.remove') + ' ' + localized(row.book, 'title')" @click="rows = rows.filter(item => item !== row); if (lastScanned === row) lastScanned = null"><Icon name="x" :size="16" /></button>
      </li>
    </ul>
    <div v-if="rows.length" class="flex flex-wrap items-center justify-between gap-2">
      <p class="font-semibold">{{ t('sh.total', { n: units }) }}</p>
      <div class="flex flex-wrap gap-2">
        <button type="button" class="btn btn-primary" :disabled="!valid || !canTransfer || saving || lookup" @click="submit('transfer')">{{ t('sh.confirm') }}</button>
        <button type="button" class="btn" :class="{ 'btn-primary': !canTransfer }" :disabled="!valid || saving || lookup" @click="confirmCount = true">{{ t('sh.confirmCount') }}</button>
      </div>
    </div>
    <p v-if="rows.length && !canTransfer" class="text-sm text-ink/70">{{ t('sh.countHint') }}</p>
  </section>
  <ConfirmDialog v-if="confirmCount" tone="primary" :title="t('sh.confirmCount')" :body="t('sh.confirmCountBody', { code: destination.code })"
    :confirm-label="t('sh.confirmCount')" :on-confirm="() => submit('count')" @close="confirmCount = false" />
  <CameraScanner v-if="camera" :key="camera" :mode="camera" :continuous="camera === 'book'" @detect="onDetect" @close="camera = ''">
    <div v-if="camera === 'book'" class="space-y-2 border-t border-line pt-3">
      <p class="text-sm text-ink/70">{{ t('sh.continuousHint') }}</p>
      <div role="status" class="space-y-1 text-sm">
        <div class="flex flex-wrap items-center justify-between gap-x-3">
          <p class="font-semibold">{{ t('sh.total', { n: units }) }}</p>
          <p v-if="lookup" class="text-ink/70">{{ t('state.loading') }}</p>
        </div>
        <div v-if="lastScanned" class="flex items-center gap-2 rounded-lg border border-line p-2">
          <Cover :src="lastScanned.book.cover_url" :title="localized(lastScanned.book, 'title')" :volume="lastScanned.book.volume" class="h-12 w-9 shrink-0 rounded" />
          <p class="min-w-0 flex-1 break-words font-semibold">{{ localized(lastScanned.book, 'title') }}<span v-if="lastScanned.book.volume_label"> · {{ lastScanned.book.volume_label }}</span></p>
          <span class="shrink-0 font-bold tabular-nums">{{ t('sh.total', { n: lastScanned.quantity }) }}</span>
        </div>
      </div>
      <p v-if="error" role="alert" class="text-sm text-danger">
        <span v-if="error.isbn" class="font-semibold">ISBN {{ error.isbn }} · </span>{{ t(error.message) }}
      </p>
      <button type="button" class="btn btn-primary w-full max-sm:min-h-12" @click="camera = ''">{{ t('sh.reviewScans') }}</button>
    </div>
  </CameraScanner>
</template>
