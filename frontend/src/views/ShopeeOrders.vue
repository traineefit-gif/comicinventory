<script setup>
import { computed, reactive, ref } from 'vue'
import { RouterLink } from 'vue-router'
import { api } from '@/api'
import ConfirmDialog from '@/components/ConfirmDialog.vue'
import Cover from '@/components/Cover.vue'
import { getLang, t } from '@/i18n'
import { baht, fmtDateTime, num } from '@/utils/format.js'
import { useLoader } from '@/composables/useLoader.js'
import ErrorState from '@/components/ErrorState.vue'
import Icon from '@/components/Icon.vue'
import Pager from '@/components/Pager.vue'
import StatCard from '@/components/StatCard.vue'
import StateBox from '@/components/StateBox.vue'

// Shopee orders read from the shop's Gmail by the Apps Script (apps-script/shopee-sync.gs).
const LIMIT = 20
const STATUS = {
  confirmed: { key: 'sp.st.confirmed', cls: 'bg-primary' },
  to_ship: { key: 'sp.st.to_ship', cls: 'bg-warning' },
  shipped: { key: 'sp.st.shipped', cls: 'bg-violet-500' },
  delivered: { key: 'sp.st.delivered', cls: 'bg-teal-600' },
  completed: { key: 'sp.st.completed', cls: 'bg-success' },
  cancelled: { key: 'sp.st.cancelled', cls: 'bg-danger' },
  other: { key: 'sp.st.other', cls: 'bg-slate-500' },
}
const DIRECTIONS = [['all', 'tab.all'], ['sale', 'sp.sale'], ['purchase', 'sp.purchase']]

const f = reactive({ direction: 'all', status: 'all', search: '', year: 'all', month: 'all' })
const page = ref(1)
const open = ref(null) // order_sn whose items are expanded

const periodParams = () => ({ ...(f.year !== 'all' && { year: f.year }), ...(f.month !== 'all' && { month: f.month }) })
const summary = useLoader((signal) => api.shopeeSummary(periodParams(), signal))
const orders = useLoader((signal) => api.shopeeOrders({
  page: page.value, limit: LIMIT, ...periodParams(),
  ...(f.direction !== 'all' && { direction: f.direction }),
  ...(f.status !== 'all' && { status: f.status }),
  ...(f.search.trim() && { search: f.search.trim() }),
}, signal))
summary.load()
orders.load()

function refilter() { page.value = 1; orders.load() }
function go(p) { page.value = p; orders.load() }
function toggle(o) {
  open.value = open.value === o.order_sn ? null : o.order_sn
  if (open.value && o.direction === 'sale') loadCut(o)
}
function reset() { Object.assign(f, { direction: 'all', status: 'all', search: '', year: 'all', month: 'all' }); refilter(); summary.load() }
function repeat() { refilter(); summary.load() }
const monthName = (m) => new Intl.DateTimeFormat(getLang(), { month: 'long' }).format(new Date(2000, m - 1, 1))
const years = computed(() => summary.data.value?.years ?? [])

const groups = computed(() => summary.data.value?.groups ?? [])
const sumSold = (k) => groups.value.filter((g) => g.direction === 'sale' && g.status !== 'cancelled').reduce((s, g) => s + g[k], 0)
const count = (fn) => groups.value.filter(fn).reduce((s, g) => s + g.n, 0)
const stats = computed(() => ({
  emails: summary.data.value?.emails ?? 0,
  sales: sumSold('baht'), shipping: sumSold('shipping'), paid: sumSold('total'),
  sold: count((g) => g.direction === 'sale' && g.status !== 'cancelled'),
  cancelled: count((g) => g.status === 'cancelled'),
  purchases: count((g) => g.direction === 'purchase'),
}))
const statsLoading = computed(() => summary.status.value === 'loading')
const items = computed(() => orders.data.value?.items ?? [])
const pages = computed(() => Math.max(1, Math.ceil((orders.data.value?.total ?? 0) / LIMIT)))
const filtered = computed(() => f.direction !== 'all' || f.status !== 'all' || f.year !== 'all' || f.month !== 'all' || !!f.search.trim())
// stock tone for one matched book: none left, or some on the shelf
const stockCls = (q) => (q > 0 ? 'bg-success/10 text-success' : 'bg-danger/10 text-danger')
const units = (o) => o.items.reduce((s, it) => s + (it.quantity ?? 0), 0)

// ---- stock cut (ตัดสต็อก) in the opened sale: the server suggests the books, a person ticks and confirms ----
// Copies are issued dated to the order; a book already cut for an order is never cut twice. Orders before
// cut_since belong to the move from the old stock app and are not cut.
const SOLD = ['to_ship', 'confirmed']
const cutInfo = reactive({}) // order_sn -> { status: 'loading' | 'ready' | 'error', data }
const picked = reactive({}) // order_sn -> Set of "lineIndex:bookId"
const cutMsg = reactive({}) // order_sn -> success text
const bookKey = (i, b) => i + ':' + b.book_id
async function loadCut(o) {
  const sn = o.order_sn
  cutInfo[sn] = { status: 'loading', data: cutInfo[sn]?.data ?? null }
  try {
    const d = await api.shopeeCutInfo(sn)
    const done = new Set(d.cut.map((m) => m.book_id))
    picked[sn] = new Set(d.items.flatMap((c, i) => (c.checked && !d.returned ? c.books.filter((b) => !done.has(b.book_id)).map((b) => bookKey(i, b)) : [])))
    cutInfo[sn] = { status: 'ready', data: d }
  } catch {
    cutInfo[sn] = { status: 'error', data: null }
  }
}
// the cut data of an order that can be cut (or put back), else null
const cutOf = (o) => (cutInfo[o.order_sn]?.status === 'ready' && cutInfo[o.order_sn].data.cuttable ? cutInfo[o.order_sn].data : null)
const cutIds = (d) => new Set(d.cut.map((m) => m.book_id))
const needsReturn = (d) => d.status === 'cancelled' && d.cut.length && !d.returned
const openBooks = (d) => { const done = cutIds(d); return d.items.some((c) => c.books.some((b) => b.ok && !done.has(b.book_id))) }
function pick(o, i, b) {
  const s = picked[o.order_sn]
  const k = bookKey(i, b)
  if (s.has(k)) s.delete(k)
  else s.add(k)
}
// the lines to send: one per book (a book named by two lines of one order adds up)
function chosen(o) {
  const d = cutOf(o)
  if (!d) return []
  const byBook = new Map()
  d.items.forEach((c, i) => c.books.forEach((b) => {
    if (!picked[o.order_sn]?.has(bookKey(i, b))) return
    const prev = byBook.get(b.book_id)
    byBook.set(b.book_id, prev
      ? { ...prev, quantity: prev.quantity + b.copies, total: prev.total + b.unit_price * b.copies }
      : { book_id: b.book_id, quantity: b.copies, total: b.unit_price * b.copies })
  }))
  return [...byBook.values()].map((l) => ({ book_id: l.book_id, quantity: l.quantity, unit_price: Math.round((l.total / l.quantity) * 100) / 100 }))
}
const copiesOf = (o) => chosen(o).reduce((s, l) => s + l.quantity, 0)
// list badge: cut, to put back, recorded as history only, or still to cut
const sinceAt = computed(() => (orders.data.value?.cut_since ? new Date(orders.data.value.cut_since + 'T00:00:00+07:00') : null))
function cutBadge(o) {
  if (o.direction !== 'sale') return null
  if (o.returned) return ['cut.badgeBack.' + o.returned, 'bg-secondary text-ink/70']
  if (o.status === 'cancelled') return o.cut_units && !o.returned ? ['cut.badgeReturn', 'bg-danger/10 text-danger'] : null
  if (o.cut_units) return ['cut.badgeDone', 'bg-success/10 text-success']
  if (o.history_units) return ['cut.badgeHistory', 'bg-secondary text-ink/70']
  if (SOLD.includes(o.status) && sinceAt.value && o.ordered_at && new Date(o.ordered_at) >= sinceAt.value) return ['cut.badgeTodo', 'bg-secondary text-ink/70']
  return null
}

const confirm = ref(null) // { kind: 'cut' | 'return' | 'back', order }
// a parcel that came back undelivered, or a buyer's return: everything cut goes back to its shelf
const backReason = ref('bounced')
const cutUnits = (d) => d.cut.reduce((s, m) => s + m.quantity, 0)
function openBack(o) { errorText.value = ''; backReason.value = 'bounced'; confirm.value = { kind: 'back', order: o } }
async function runBack() {
  const o = confirm.value.order
  const reason = backReason.value
  errorText.value = ''
  try { await api.shopeeReturnOrder(o.order_sn, reason) } catch (e) { errorText.value = t('cut.errSave'); throw e }
  o.returned = reason
  cutMsg[o.order_sn] = t('cut.backDone', { order: o.order_sn })
  loadCut(o)
}
const errorText = ref('')
async function runCut() {
  const o = confirm.value.order
  const n = copiesOf(o)
  errorText.value = ''
  try {
    await api.shopeeCutOrder(o.order_sn, chosen(o))
  } catch (e) {
    errorText.value = /not enough stock/.test(e.reason ?? '') ? t('cut.errStock') : /already cut/.test(e.reason ?? '') ? t('cut.errDone') : t('cut.errSave')
    throw e
  }
  o.cut_units = (o.cut_units ?? 0) + n
  cutMsg[o.order_sn] = t('cut.saved', { n: num(n), order: o.order_sn })
  loadCut(o)
}
async function runReturn() {
  const o = confirm.value.order
  errorText.value = ''
  try { await api.shopeeReturnOrder(o.order_sn) } catch (e) { errorText.value = t('cut.errSave'); throw e }
  o.returned = 'cancelled'
  cutMsg[o.order_sn] = t('cut.returned', { order: o.order_sn })
  loadCut(o)
}
const KIND = { set: 'cut.kSet', partial: 'cut.kPartial', card: 'cut.kCard', no_match: 'cut.kNoMatch', not_in_inventory: 'cut.kNotIn', volume_unknown: 'cut.kVolUnknown' }
const vol = (b) => (b.volume_label ? t('sp.vol', { v: b.volume_label }) : t('cut.single'))
const sel = 'h-10 rounded-xl border border-line bg-surface px-3 pr-2 text-sm font-semibold focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary/30'
</script>

<template>
  <div class="flex flex-wrap items-start gap-3">
    <div class="min-w-0">
      <h1 class="flex items-center gap-2 text-2xl font-bold"><Icon name="box" :size="26" />{{ t('nav.shopee') }}</h1>
      <p class="mt-1 text-sm text-ink/70">{{ t('sp.subtitle') }}</p>
    </div>
    <div class="ml-auto flex flex-col items-end gap-2">
    <div class="flex flex-wrap justify-end gap-2">
      <RouterLink to="/shopee/report" class="btn"><Icon name="chart" :size="16" />{{ t('rpt.title') }}</RouterLink>
    </div>
    <p v-if="summary.data.value?.last_sync_at" class="flex items-center gap-1.5 text-xs text-ink/60"><Icon name="refresh" :size="14" />{{ t('sp.lastSync') }} {{ fmtDateTime(summary.data.value.last_sync_at) }}</p>
    </div>
  </div>

  <div class="grid grid-cols-1 gap-4 min-[480px]:grid-cols-2 xl:grid-cols-4">
    <StatCard tone="warning" ic="mail" :label="t('sp.statEmails')" :value="stats.emails" :unit="t('sp.emailUnit')" :loading="statsLoading" />
    <StatCard tone="success" ic="money" :label="t('sp.statSales')" :value="Math.round(stats.sales)" :unit="t('is.baht')" :sub="t('sp.statSalesSub', { n: num(stats.sold) })"
      :detail="t('sp.statSalesDetail', { s: num(Math.round(stats.shipping)), d: num(Math.round(stats.sales + stats.shipping - stats.paid)), p: num(Math.round(stats.paid)) })" :loading="statsLoading" />
    <StatCard tone="danger" ic="x" :label="t('sp.st.cancelled')" :value="stats.cancelled" :unit="t('sp.orders')" :loading="statsLoading" />
    <StatCard tone="purple" ic="download" :label="t('sp.purchase')" :value="stats.purchases" :unit="t('sp.orders')" :loading="statsLoading" />
  </div>

  <div class="flex flex-wrap items-center gap-2">
    <div role="tablist" :aria-label="t('sp.direction')" class="flex rounded-xl border border-line bg-surface p-0.5">
      <button v-for="[k, l] in DIRECTIONS" :key="k" type="button" role="tab" :aria-selected="f.direction === k" class="min-h-9 rounded-lg px-3 text-sm font-semibold transition-colors" :class="f.direction === k ? 'bg-primary text-white' : 'text-ink/70 hover:bg-secondary'" @click="f.direction = k; refilter()">{{ t(l) }}</button>
    </div>
    <select v-model="f.status" :aria-label="t('sp.allStatus')" :class="sel" @change="refilter">
      <option value="all">{{ t('sp.allStatus') }}</option>
      <option value="open">{{ t('sp.open') }}</option>
      <option v-for="(v, k) in STATUS" :key="k" :value="k">{{ t(v.key) }}</option>
    </select>
    <select v-model="f.year" :aria-label="t('sp.year')" :class="sel" @change="repeat">
      <option value="all">{{ t('sp.allYears') }}</option>
      <option v-for="y in years" :key="y" :value="String(y)">{{ y }}</option>
    </select>
    <select v-model="f.month" :aria-label="t('sp.month')" :class="sel" @change="repeat">
      <option value="all">{{ t('sp.allMonths') }}</option>
      <option v-for="m in 12" :key="m" :value="String(m)">{{ String(m).padStart(2, '0') }} · {{ monthName(m) }}</option>
    </select>
    <form class="ml-auto flex min-w-0 flex-1 items-center gap-2 sm:max-w-sm" @submit.prevent="refilter">
      <input v-model="f.search" type="search" :placeholder="t('sp.searchPh')" :aria-label="t('sp.searchPh')" class="h-10 min-w-0 flex-1 rounded-xl border border-line bg-surface px-3 text-sm focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary/30">
      <button type="submit" class="btn btn-primary w-10 !px-0" :aria-label="t('mv.search')"><Icon name="search" :size="16" /></button>
    </form>
  </div>

  <div v-if="orders.status.value === 'loading'" role="status" :aria-label="t('state.loading')" class="card space-y-3 p-4"><div v-for="n in 6" :key="n" class="skeleton h-9"></div></div>
  <ErrorState v-else-if="orders.status.value === 'error'" @retry="orders.load()" />
  <StateBox v-else-if="!items.length && filtered" icon="search" :title="t('state.noResultTitle')" :body="t('state.noResultBody')">
    <button type="button" class="btn mt-3" @click="reset">{{ t('action.clear') }}</button>
  </StateBox>
  <StateBox v-else-if="!items.length" icon="box" :title="t('sp.emptyTitle')" :body="t('sp.emptyBody')" />
  <template v-else>
    <div class="card relative overflow-x-auto">
      <table class="w-full min-w-[56rem] text-sm">
        <thead class="border-b border-line bg-secondary/40 text-left text-xs text-ink/70">
          <tr>
            <th scope="col" class="px-4 py-2.5">{{ t('sp.colDate') }}</th>
            <th scope="col" class="px-4 py-2.5">{{ t('sp.colOrder') }}</th>
            <th scope="col" class="px-4 py-2.5">{{ t('sp.colStatus') }}</th>
            <th scope="col" class="px-4 py-2.5">{{ t('sp.colItems') }}</th>
            <th scope="col" class="px-4 py-2.5">{{ t('sp.colParty') }}</th>
            <th scope="col" class="px-4 py-2.5 text-right">{{ t('sp.colTotal') }}</th>
            <th scope="col" class="w-10 px-2 py-2.5"><span class="sr-only">{{ t('sp.showItems') }}</span></th>
          </tr>
        </thead>
        <tbody>
          <template v-for="o in items" :key="o.order_sn">
            <tr class="cursor-pointer border-b border-line align-top last:border-0 hover:bg-secondary/20" :class="open === o.order_sn ? 'bg-secondary/30' : ''" @click="toggle(o)">
              <td class="whitespace-nowrap px-4 py-3 text-ink/80">{{ o.ordered_at ? fmtDateTime(o.ordered_at) : '–' }}</td>
              <td class="px-4 py-3">
                <p class="font-mono text-xs font-semibold">{{ o.order_sn }}</p>
                <p class="mt-0.5 flex flex-wrap gap-1 text-xs">
                  <span class="rounded px-1.5 py-0.5 font-medium" :class="o.direction === 'sale' ? 'bg-primary/10 text-primary' : 'bg-violet-500/10 text-violet-600'">{{ t(o.direction === 'sale' ? 'sp.sale' : 'sp.purchase') }}</span>
                  <span v-if="o.cod" class="rounded bg-warning/10 px-1.5 py-0.5 font-medium text-warning">{{ t('sp.cod') }}</span>
                  <span v-if="cutBadge(o)" class="rounded px-1.5 py-0.5 font-medium" :class="cutBadge(o)[1]">{{ t(cutBadge(o)[0]) }}</span>
                </p>
              </td>
              <td class="px-4 py-3"><span class="inline-block whitespace-nowrap rounded-full px-2 py-1 text-xs font-semibold leading-none text-white" :class="STATUS[o.status]?.cls">{{ t(STATUS[o.status]?.key ?? 'sp.st.other') }}</span></td>
              <td class="max-w-[26rem] px-4 py-3">
                <p class="truncate font-medium" :title="o.items[0]?.name">{{ o.items[0]?.name ?? '–' }}</p>
                <p class="text-xs text-ink/60">
                  <template v-if="o.items[0]?.option">{{ o.items[0].option }} · </template>{{ t('sp.units', { n: num(units(o)) }) }}
                  <span v-if="o.items.length > 1" class="ml-1 font-semibold text-primary">{{ t('sp.more', { n: o.items.length - 1 }) }}</span>
                </p>
              </td>
              <td class="px-4 py-3 text-ink/80">{{ o.counterparty ?? '–' }}</td>
              <td class="whitespace-nowrap px-4 py-3 text-right font-semibold tabular-nums">{{ o.total == null ? '–' : baht(o.total) }}</td>
              <td class="px-2 py-2.5 text-right">
                <button type="button" class="grid size-8 place-items-center rounded-lg text-ink/60 hover:bg-secondary hover:text-primary" :aria-expanded="open === o.order_sn" :aria-controls="'items-' + o.order_sn"
                  :aria-label="(open === o.order_sn ? t('sp.hide') : t('sp.showItems')) + ' ' + o.order_sn" @click.stop="toggle(o)">
                  <Icon name="chevronDown" :size="16" class="transition-transform" :class="open === o.order_sn ? 'rotate-180' : ''" />
                </button>
              </td>
            </tr>
            <tr v-if="open === o.order_sn" :id="'items-' + o.order_sn" class="border-b border-line bg-bg/60">
              <td colspan="7" class="px-4 py-3">
                <div class="grid gap-4 lg:grid-cols-[minmax(0,1fr)_15rem]">
                  <div class="overflow-hidden rounded-lg border border-line bg-surface">
                    <table class="w-full text-xs">
                      <thead class="bg-secondary/40 text-left text-ink/70">
                        <tr>
                          <th scope="col" class="w-8 px-3 py-2">#</th>
                          <th scope="col" class="px-3 py-2">{{ t('sp.colItems') }}</th>
                          <th scope="col" class="px-3 py-2 text-right">{{ t('sp.colQty') }}</th>
                          <th scope="col" class="px-3 py-2 text-right">{{ t('sp.colPrice') }}</th>
                          <th scope="col" class="px-3 py-2 text-right">{{ t('sp.colLine') }}</th>
                        </tr>
                      </thead>
                      <tbody>
                        <tr v-for="(it, i) in o.items" :key="i" class="border-t border-line align-top">
                          <td class="px-3 py-2 text-ink/50">{{ i + 1 }}</td>
                          <td class="px-3 py-2">
                            <p class="font-medium">{{ it.name }}</p><p v-if="it.option" class="text-ink/60">{{ it.option }}</p>
                            <div v-if="cutOf(o)?.items[i]" class="mt-1.5 space-y-1.5">
                              <p v-if="KIND[cutOf(o).items[i].kind]" class="flex items-center gap-1.5 font-medium" :class="cutOf(o).items[i].books.length ? 'text-warning' : 'text-ink/60'">
                                <Icon :name="cutOf(o).items[i].books.length ? 'info' : 'alert'" :size="13" />{{ t(KIND[cutOf(o).items[i].kind], { v: cutOf(o).items[i].missing.join(', ') }) }}
                                <RouterLink v-if="!cutOf(o).items[i].books.length" :to="{ path: cutOf(o).items[i].kind === 'card' ? '/cards/issue' : '/books/issue', query: { order: o.order_sn, ...(it.price != null && { price: it.price }) } }" class="ml-1 text-primary hover:underline">{{ t('cut.manual') }}</RouterLink>
                              </p>
                              <div v-if="cutOf(o).items[i].books.length" class="flex flex-wrap gap-2">
                                <label v-for="b in cutOf(o).items[i].books" :key="b.book_id"
                                  class="flex min-w-[12rem] max-w-full items-center gap-2 rounded-md border p-1.5 pr-2 transition-colors"
                                  :class="cutIds(cutOf(o)).has(b.book_id) ? 'border-success/40 bg-success/5' : picked[o.order_sn]?.has(bookKey(i, b)) ? 'border-primary bg-secondary/50' : 'border-line bg-surface'">
                                  <input v-if="!cutIds(cutOf(o)).has(b.book_id)" type="checkbox" class="size-4" :disabled="!b.ok || o.status === 'cancelled' || !!cutOf(o).returned"
                                    :checked="picked[o.order_sn]?.has(bookKey(i, b))" @change="pick(o, i, b)">
                                  <Icon v-else name="check" :size="16" class="text-success" />
                                  <Cover :src="b.cover_url" :title="cutOf(o).items[i].set?.title" :volume="b.volume_label" class="h-10 w-7 shrink-0 rounded" />
                                  <span class="min-w-0 flex-1 space-y-0.5 leading-tight">
                                    <span class="block font-semibold">{{ vol(b) }} <span class="font-normal text-ink/70">× {{ b.copies }} · {{ baht(b.unit_price) }}</span></span>
                                    <span v-if="cutIds(cutOf(o)).has(b.book_id)" class="block text-success">{{ t('cut.bookDone') }}</span>
                                    <span v-else-if="b.stock == null" class="block text-ink/60">{{ t('cut.uncounted') }}</span>
                                    <span v-else-if="!b.ok" class="block text-danger">{{ t('cut.short', { n: b.stock }) }}</span>
                                    <span v-else class="block text-ink/60">{{ t('sp.left', { n: b.stock }) }}</span>
                                    <span v-if="b.changed_after && !cutIds(cutOf(o)).has(b.book_id)" class="block text-warning">{{ t('cut.changedAfter') }}</span>
                                  </span>
                                </label>
                              </div>
                            </div>
                            <div v-else-if="it.match" class="mt-1.5 rounded-md border border-line bg-bg/60 p-2">
                              <p class="flex flex-wrap items-center gap-1 text-ink/70"><Icon name="book" :size="13" />{{ t('sp.inStock') }} <span class="font-semibold text-ink">{{ it.match.set.title }}</span></p>
                              <ul v-if="it.match.books.length" class="mt-1.5 flex flex-wrap gap-2">
                                <li v-for="b in it.match.books" :key="b.id" class="flex items-center gap-2 rounded-md border border-line bg-surface p-1 pr-2">
                                  <Cover :src="b.cover_url" :title="it.match.set.title" :volume="b.volume_label" class="h-10 w-7 shrink-0 rounded" />
                                  <div class="leading-tight">
                                    <p class="font-semibold">{{ b.volume_label ? t('sp.vol', { v: b.volume_label }) : '–' }}</p>
                                    <p v-if="b.isbn" class="font-mono text-[10px] text-ink/50">{{ b.isbn }}</p>
                                    <p class="mt-0.5"><span class="rounded px-1 py-px font-semibold" :class="stockCls(b.quantity)">{{ t('sp.left', { n: num(b.quantity) }) }}</span><span v-if="b.locations" class="ml-1 text-ink/60">{{ b.locations }}</span></p>
                                  </div>
                                  <div class="ml-1 flex flex-col gap-1">
                                    <RouterLink :to="{ path: '/books/issue', query: { book: b.id, order: o.order_sn, ...(it.price != null && { price: it.price }) } }" class="rounded-md bg-primary/10 px-2 py-1 text-center font-semibold text-primary hover:bg-primary hover:text-white" :aria-label="t('sp.toIssue') + ' ' + it.match.set.title + ' ' + t('sp.vol', { v: b.volume_label })">{{ t('sp.toIssue') }}</RouterLink>
                                    <RouterLink :to="{ path: '/books/receive', query: { book: b.id, ...(it.price != null && { price: it.price }) } }" class="rounded-md bg-success/10 px-2 py-1 text-center font-semibold text-success hover:bg-success hover:text-white" :aria-label="t('sp.toReceive') + ' ' + it.match.set.title + ' ' + t('sp.vol', { v: b.volume_label })">{{ t('sp.toReceive') }}</RouterLink>
                                  </div>
                                </li>
                              </ul>
                              <p v-if="it.match.missing.length" class="mt-1 text-warning">{{ t('sp.notInStock', { v: it.match.missing.join(', ') }) }}</p>
                              <p v-if="!it.match.books.length && !it.match.missing.length" class="mt-1 text-ink/60">{{ t('sp.noVolume') }}</p>
                            </div>
                            <p v-else-if="it.match === null" class="mt-1 flex items-center gap-1 text-ink/50"><Icon name="search" :size="12" />{{ t('sp.noMatch') }}</p>
                          </td>
                          <td class="px-3 py-2 text-right tabular-nums">{{ num(it.quantity) }}</td>
                          <td class="whitespace-nowrap px-3 py-2 text-right tabular-nums">{{ it.price == null ? '–' : baht(it.price) }}</td>
                          <td class="whitespace-nowrap px-3 py-2 text-right font-semibold tabular-nums">{{ it.price == null ? '–' : baht(it.price * it.quantity) }}</td>
                        </tr>
                        <tr v-if="!o.items.length"><td colspan="5" class="px-3 py-3 text-center text-ink/60">{{ t('sp.noItems') }}</td></tr>
                      </tbody>
                    </table>
                    <!-- stock cut for this sale -->
                    <div v-if="o.direction === 'sale' && cutInfo[o.order_sn]" class="space-y-2 border-t border-line p-3">
                      <p v-if="cutMsg[o.order_sn]" role="status" class="msg-in flex items-center gap-1.5 font-semibold text-success"><Icon name="check" :size="16" />{{ cutMsg[o.order_sn] }}</p>
                      <p v-if="cutInfo[o.order_sn].status === 'loading' && !cutInfo[o.order_sn].data" class="skeleton h-8"></p>
                      <p v-else-if="cutInfo[o.order_sn].status === 'error'" class="flex items-center gap-2 text-danger"><Icon name="alert" :size="14" />{{ t('cut.loadErr') }}
                        <button type="button" class="btn ml-auto" @click="loadCut(o)">{{ t('action.retry') }}</button></p>
                      <p v-else-if="cutInfo[o.order_sn].data?.reason === 'before_start' && SOLD.includes(o.status)" class="flex items-center gap-1.5 text-ink/60">
                        <Icon name="info" :size="14" />{{ t('cut.beforeStart', { date: cutInfo[o.order_sn].data.since }) }}</p>
                      <template v-else-if="cutOf(o)">
                        <p v-if="needsReturn(cutOf(o))" role="alert" class="flex flex-wrap items-center gap-2 rounded-lg bg-danger-soft p-2.5 font-medium text-danger">
                          <Icon name="alert" :size="16" />{{ t('cut.cancelledAfter') }}
                          <button type="button" class="btn btn-danger ml-auto" @click="errorText = ''; confirm = { kind: 'return', order: o }">{{ t('cut.return') }}</button>
                        </p>
                        <p v-else-if="cutOf(o).returned" class="flex items-center gap-1.5 font-semibold text-ink/70"><Icon name="download" :size="16" />{{ t('cut.backed', { reason: t('cut.why.' + cutOf(o).returned) }) }}</p>
                        <div v-else-if="o.status !== 'cancelled' && openBooks(cutOf(o))" class="flex flex-wrap items-center justify-end gap-3">
                          <span v-if="cutOf(o).cut.length" class="mr-auto flex flex-wrap items-center gap-3"><span class="font-semibold text-warning">{{ t('cut.isPartly') }}</span>
                            <button type="button" class="btn" @click="openBack(o)"><Icon name="download" :size="16" />{{ t('cut.back') }}</button></span>
                          <span class="text-ink/70">{{ t('cut.selected', { n: num(copiesOf(o)) }) }}</span>
                          <button type="button" class="btn btn-primary" :disabled="!copiesOf(o)" @click="errorText = ''; confirm = { kind: 'cut', order: o }">
                            <Icon name="upload" :size="16" />{{ t('cut.cut', { n: num(copiesOf(o)) }) }}
                          </button>
                        </div>
                        <div v-else-if="cutOf(o).cut.length" class="flex flex-wrap items-center gap-3">
                          <p class="mr-auto flex items-center gap-1.5 font-semibold text-success"><Icon name="check" :size="16" />{{ t('cut.isDone') }}</p>
                          <button v-if="o.status !== 'cancelled'" type="button" class="btn" @click="openBack(o)"><Icon name="download" :size="16" />{{ t('cut.back') }}</button>
                        </div>
                      </template>
                    </div>
                  </div>
                  <div class="space-y-3 text-xs">
                    <dl class="space-y-1 rounded-lg border border-line bg-surface p-3">
                      <div class="flex justify-between"><dt class="text-ink/70">{{ t('sp.subtotal') }}</dt><dd class="tabular-nums">{{ o.subtotal == null ? '–' : baht(o.subtotal) }}</dd></div>
                      <div class="flex justify-between"><dt class="text-ink/70">{{ t('sp.shipping') }}</dt><dd class="tabular-nums">{{ o.shipping == null ? '–' : baht(o.shipping) }}</dd></div>
                      <div class="flex justify-between border-t border-line pt-1 font-semibold"><dt>{{ t('sp.colTotal') }}</dt><dd class="tabular-nums">{{ o.total == null ? '–' : baht(o.total) }}</dd></div>
                    </dl>
                    <div v-if="o.history?.length" class="rounded-lg border border-line bg-surface p-3">
                      <p class="mb-1.5 font-semibold">{{ t('sp.history') }}</p>
                      <ol class="space-y-1">
                        <li v-for="(h, i) in o.history" :key="i" class="flex items-center gap-2">
                          <span class="size-2 shrink-0 rounded-full" :class="STATUS[h.status]?.cls ?? 'bg-slate-500'"></span>
                          <span class="flex-1">{{ t(STATUS[h.status]?.key ?? 'sp.st.other') }}</span>
                          <span class="text-ink/60 tabular-nums">{{ fmtDateTime(h.at) }}</span>
                        </li>
                      </ol>
                    </div>
                  </div>
                </div>
              </td>
            </tr>
          </template>
        </tbody>
      </table>
    </div>
    <ConfirmDialog v-if="confirm?.kind === 'cut'" tone="primary" :title="t('cut.confirmTitle')"
      :body="t('cut.confirmBody', { n: num(copiesOf(confirm.order)), order: confirm.order.order_sn, date: fmtDateTime(confirm.order.ordered_at) })"
      :confirm-label="t('cut.cut', { n: num(copiesOf(confirm.order)) })" :error-text="errorText" :on-confirm="runCut" @close="confirm = null" />
    <ConfirmDialog v-if="confirm?.kind === 'back'" tone="primary" :title="t('cut.backTitle')"
      :body="t('cut.backBody', { order: confirm.order.order_sn, n: num(cutUnits(cutOf(confirm.order) ?? { cut: [] })) })" :confirm-label="t('cut.back')" :error-text="errorText" :on-confirm="runBack" @close="confirm = null">
      <fieldset class="mt-4">
        <legend class="text-sm font-semibold">{{ t('cut.backWhy') }}</legend>
        <div class="mt-2 flex flex-wrap gap-2">
          <label v-for="r in ['bounced', 'customer']" :key="r" class="flex min-h-10 cursor-pointer items-center gap-2 rounded-xl border px-3 text-sm font-medium"
            :class="backReason === r ? 'border-primary bg-secondary/50' : 'border-line'">
            <input v-model="backReason" type="radio" name="back-reason" :value="r" class="size-4 accent-primary">{{ t('cut.why.' + r) }}
          </label>
        </div>
      </fieldset>
    </ConfirmDialog>
    <ConfirmDialog v-if="confirm?.kind === 'return'" tone="primary" :title="t('cut.returnTitle')"
      :body="t('cut.returnBody', { order: confirm.order.order_sn })" :confirm-label="t('cut.return')" :error-text="errorText" :on-confirm="runReturn" @close="confirm = null" />
    <div class="flex flex-wrap items-center gap-3">
      <p class="text-sm text-ink/70">{{ t('mv.showing', { a: (page - 1) * LIMIT + 1, b: (page - 1) * LIMIT + items.length, n: orders.data.value.total }) }}</p>
      <Pager inline :page="page" :pages="pages" @go="go" />
    </div>
  </template>
</template>
