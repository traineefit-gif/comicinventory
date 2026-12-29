<script setup>
import { computed, reactive, ref } from 'vue'
import { RouterLink } from 'vue-router'
import { api } from '@/api'
import { getLang, t } from '@/i18n'
import { fmtDateTime, num } from '@/utils/format.js'
import { useLoader } from '@/composables/useLoader.js'
import ErrorState from '@/components/ErrorState.vue'
import Icon from '@/components/Icon.vue'
import Pager from '@/components/Pager.vue'
import StatCard from '@/components/StatCard.vue'
import StateBox from '@/components/StateBox.vue'
import StatusTabs from '@/components/StatusTabs.vue'

// The shop's own sales book, every channel (loaded from the report workbook; stock is not involved).
const CHANNELS = { shopee: 'bg-primary', preorder: 'bg-violet-500', facebook: 'bg-success', walkin: 'bg-warning', waseda: 'bg-slate-500' }
const KEYS = Object.keys(CHANNELS)
const year = ref('all')
const tab = ref('overview')
const TABS = [['overview', 'sr.overview', 'primary'], ['sale', 'sr.records', 'success'], ['no_price', 'sr.noPrice', 'warning'], ['excluded', 'sr.excluded', 'danger'], ['checks', 'sr.checks', 'muted']]
const yearQ = () => (year.value === 'all' ? {} : { year: year.value })
const report = useLoader((signal) => api.salesReport(yearQ(), signal))
report.load()
const d = computed(() => report.data.value)
const loading = computed(() => report.status.value === 'loading')
const baht = (v) => '฿' + num(Math.round(v ?? 0))
const pct = (v, all) => (all ? Math.round((v / all) * 1000) / 10 : 0)
const pad = (n) => String(n).padStart(2, '0')

const channels = computed(() => {
  const by = Object.fromEntries(KEYS.map((k) => [k, { key: k, baht: 0, orders: 0, units: 0 }]))
  for (const m of d.value?.months ?? []) { const c = by[m.channel]; c.baht += m.baht; c.orders += m.orders; c.units += m.units }
  return Object.values(by).filter((c) => c.orders || c.baht)
})
const totals = computed(() => channels.value.reduce((s, c) => ({ baht: s.baht + c.baht, orders: s.orders + c.orders, units: s.units + c.units }), { baht: 0, orders: 0, units: 0 }))
const byYear = computed(() => {
  const rows = new Map()
  for (const r of d.value?.by_year ?? []) {
    const y = rows.get(r.year) ?? { year: r.year, total: 0, orders: 0 }
    y[r.channel] = r.baht; y.total += r.baht; y.orders += r.orders
    rows.set(r.year, y)
  }
  return [...rows.values()]
})
const years = computed(() => byYear.value.map((y) => y.year))
const cats = computed(() => ['books', 'cards'].map((k) => ({ key: k, baht: 0, units: 0, ...d.value?.categories.find((c) => c.category === k) })))

const months = computed(() => {
  const rows = d.value?.months ?? []
  if (!rows.length) return []
  const by = new Map()
  for (const r of rows) {
    const m = by.get(r.month) ?? { month: r.month, baht: 0, orders: 0, units: 0, ch: {} }
    m.baht += r.baht; m.orders += r.orders; m.units += r.units; m.ch[r.channel] = r.baht
    by.set(r.month, m)
  }
  let [y, m] = (d.value.year ? d.value.year + '-01' : rows[0].month).split('-').map(Number)
  const last = d.value.year ? d.value.year + '-12' : rows.at(-1).month
  const out = []
  for (let k = `${y}-${pad(m)}`; k <= last; m === 12 ? (y++, m = 1) : m++, k = `${y}-${pad(m)}`) out.push(by.get(k) ?? { month: k, baht: 0, orders: 0, units: 0, ch: {} })
  return out
})
const peak = computed(() => Math.max(1, ...months.value.map((m) => m.baht)))
const monthName = (k, month) => { const [y, m] = k.split('-').map(Number); return new Intl.DateTimeFormat(getLang(), { month, year: month === 'long' ? 'numeric' : '2-digit' }).format(new Date(y, m - 1, 1)) }
const hot = ref(-1)
const hotMonth = computed(() => months.value[hot.value] ?? null)
const hotAt = computed(() => (hot.value + 0.5) / (months.value.length || 1))
const asTable = ref(false)
function chartKey(e) {
  const n = months.value.length
  const step = { ArrowRight: 1, ArrowLeft: -1 }[e.key]
  if (!n) return
  if (step) hot.value = hot.value < 0 ? n - 1 : Math.min(n - 1, Math.max(0, hot.value + step))
  else if (e.key === 'Home') hot.value = 0
  else if (e.key === 'End') hot.value = n - 1
  else if (e.key === 'Escape') hot.value = -1
  else return
  e.preventDefault()
}

// the lines: sales, orders without a price, lines left out
const LIMIT = 25
const f = reactive({ channel: 'all', search: '' })
const page = ref(1)
const list = useLoader((signal) => api.salesRecords({ kind: tab.value, page: page.value, limit: LIMIT, ...yearQ(),
  ...(f.channel !== 'all' && { channel: f.channel }), ...(f.search.trim() && { search: f.search.trim() }) }, signal))
const isList = computed(() => ['sale', 'no_price', 'excluded'].includes(tab.value))
const items = computed(() => list.data.value?.items ?? [])
const pages = computed(() => Math.max(1, Math.ceil((list.data.value?.total ?? 0) / LIMIT)))
let timer
const refilter = () => { page.value = 1; if (isList.value) list.load() }
const onSearch = () => { clearTimeout(timer); timer = setTimeout(refilter, 300) }
const onTab = (k) => { tab.value = k; refilter() }
const onYear = () => { hot.value = -1; report.load(); refilter() }
const go = (p) => { page.value = p; list.load() }
const counts = computed(() => ({ no_price: d.value?.not_counted.no_price?.n ?? 0, excluded: d.value?.not_counted.excluded?.n ?? 0, checks: d.value?.checks.length ?? 0 }))
</script>

<template>
  <div class="flex flex-wrap items-start gap-3">
    <div class="min-w-0">
      <h1 class="flex items-center gap-2 text-2xl font-bold"><Icon name="money" :size="26" />{{ t('sr.title') }}</h1>
      <p class="mt-1 max-w-3xl text-sm text-ink/70">{{ t('sr.subtitle') }}<template v-if="d?.imported_at"> · {{ t('sr.imported', { d: fmtDateTime(d.imported_at) }) }}</template></p>
    </div>
    <div class="ml-auto flex items-center gap-2">
      <select v-model="year" :aria-label="t('sp.year')" class="h-10 rounded-xl border border-line bg-surface px-3 pr-2 text-sm font-semibold" @change="onYear">
        <option value="all">{{ t('rpt.allTime') }}</option>
        <option v-for="y in years" :key="y" :value="String(y)">{{ y }}</option>
      </select>
      <RouterLink to="/sales/shopee" class="btn"><Icon name="copy" :size="16" />{{ t('sr.compare') }}</RouterLink>
    </div>
  </div>

  <ErrorState v-if="report.status.value === 'error'" @retry="report.load" />
  <StateBox v-else-if="d && !d.by_year.length" icon="money" :title="t('sr.emptyTitle')" :body="t('sr.emptyBody')" />
  <template v-else>
    <div class="grid grid-cols-2 gap-2.5 lg:grid-cols-4">
      <StatCard compact tone="success" ic="money" :label="t('rpt.sales')" :value="Math.round(totals.baht)" :unit="t('is.baht')" :loading="loading" />
      <StatCard compact tone="primary" ic="box" :label="t('rpt.orders')" :value="totals.orders" :unit="t('sp.orders')" :sub="t('rpt.avg', { v: totals.orders ? baht(totals.baht / totals.orders) : '–' })" :loading="loading" />
      <StatCard compact tone="purple" ic="book" :label="t('rpt.units')" :value="totals.units" :unit="t('unit.items')" :loading="loading" />
      <StatCard compact tone="warning" ic="alert" :label="t('sr.noPriceN')" :value="counts.no_price" :unit="t('sp.orders')" :sub="t('sr.noPriceSub')" :loading="loading" />
    </div>
    <StatusTabs :model-value="tab" :defs="TABS" :counts="counts" @update:model-value="onTab" />

    <div v-if="!d" class="card skeleton h-72"></div>
    <template v-else-if="tab === 'overview'">
      <section class="card fade-in min-w-0 p-5">
        <div class="mb-3 flex flex-wrap items-center gap-x-4 gap-y-1">
          <h2 class="text-base font-bold">{{ t('rpt.byMonth') }}</h2>
          <span v-for="c in channels" :key="c.key" class="flex items-center gap-1.5 text-xs text-ink/70"><span class="size-2.5 rounded-full" :class="CHANNELS[c.key]"></span>{{ t('sr.ch.' + c.key) }}</span>
          <button type="button" class="ml-auto text-sm font-semibold text-primary hover:underline" :aria-pressed="asTable" @click="asTable = !asTable">{{ t(asTable ? 'rpt.showChart' : 'rpt.showTable') }}</button>
        </div>
        <div v-if="!asTable && months.length" class="relative">
          <div class="flex h-56 items-end gap-0.5 border-b border-line focus:outline-none focus-visible:ring-2 focus-visible:ring-primary/40" tabindex="0" role="group"
            :aria-label="t('rpt.chartHelp')" @keydown="chartKey" @focus="hot < 0 && (hot = months.length - 1)" @blur="hot = -1" @pointerleave="hot = -1">
            <div v-for="(m, i) in months" :key="m.month" class="flex h-full min-w-0 flex-1 items-end justify-center rounded-t-sm" :class="hot === i && 'bg-ink/[0.07]'" @pointerenter="hot = i" @pointerdown="hot = i">
              <span class="grow-y flex w-full max-w-6 flex-col-reverse gap-px overflow-hidden rounded-t transition-opacity" :class="hot >= 0 && hot !== i && 'opacity-60'" :style="{ height: (m.baht / peak) * 100 + '%', minHeight: m.baht ? '2px' : '0' }">
                <span v-for="k in KEYS.filter((k) => m.ch[k])" :key="k" class="w-full" :class="CHANNELS[k]" :style="{ flex: `${m.ch[k]} 0 0px` }"></span>
              </span>
            </div>
          </div>
          <div v-if="hotMonth" class="tip-in pointer-events-none absolute top-0 z-10 min-w-40 rounded-lg border border-line bg-surface px-3 py-2 text-xs shadow-[var(--shadow-card)]"
            :style="{ left: hotAt * 100 + '%', transform: `translateX(${hotAt < 0.5 ? '10px' : 'calc(-100% - 10px)'})` }" role="status" aria-live="polite">
            <p class="mb-1 font-medium text-ink/70">{{ monthName(hotMonth.month, 'long') }}</p>
            <p><strong class="text-sm tabular-nums">{{ baht(hotMonth.baht) }}</strong></p>
            <p v-for="k in KEYS.filter((k) => hotMonth.ch[k])" :key="k" class="flex items-center gap-1.5"><span class="size-2 rounded-full" :class="CHANNELS[k]"></span>{{ t('sr.ch.' + k) }}<span class="ml-auto pl-3 tabular-nums">{{ baht(hotMonth.ch[k]) }}</span></p>
            <p class="mt-1 text-ink/70">{{ t('rpt.tipLine', { o: num(hotMonth.orders), u: num(hotMonth.units) }) }}</p>
          </div>
          <div class="mt-1 flex justify-between text-xs text-ink/60"><span>{{ monthName(months[0].month, 'short') }}</span><span>{{ monthName(months[Math.floor(months.length / 2)].month, 'short') }}</span><span>{{ monthName(months.at(-1).month, 'short') }}</span></div>
        </div>
        <div v-else class="max-h-96 overflow-auto rounded-lg border border-line">
          <table class="w-full text-sm">
            <thead class="sticky top-0 bg-surface text-xs text-ink/70"><tr>
              <th scope="col" class="px-3 py-2 text-left">{{ t('rpt.month') }}</th><th v-for="c in channels" :key="c.key" scope="col" class="px-3 py-2 text-right">{{ t('sr.ch.' + c.key) }}</th>
              <th scope="col" class="px-3 py-2 text-right">{{ t('sr.total') }}</th><th scope="col" class="px-3 py-2 text-right">{{ t('rpt.orders') }}</th><th scope="col" class="px-3 py-2 text-right">{{ t('rpt.units') }}</th>
            </tr></thead>
            <tbody><tr v-for="m in [...months].reverse()" :key="m.month" class="border-t border-line text-right tabular-nums">
              <td class="whitespace-nowrap px-3 py-1.5 text-left">{{ monthName(m.month, 'long') }}</td><td v-for="c in channels" :key="c.key" class="px-3 py-1.5">{{ m.ch[c.key] ? baht(m.ch[c.key]) : '–' }}</td>
              <td class="px-3 py-1.5 font-semibold">{{ baht(m.baht) }}</td><td class="px-3 py-1.5">{{ num(m.orders) }}</td><td class="px-3 py-1.5">{{ num(m.units) }}</td>
            </tr></tbody>
          </table>
        </div>
      </section>

      <div class="grid gap-4 lg:grid-cols-3">
        <section class="card fade-in min-w-0 p-5">
          <h2 class="mb-4 text-base font-bold">{{ t('sr.byChannel') }}</h2>
          <ul class="space-y-4">
            <li v-for="c in channels" :key="c.key">
              <div class="mb-1.5 flex items-baseline justify-between gap-2 text-sm">
                <span class="flex items-center gap-2 font-semibold"><span class="size-2.5 rounded-full" :class="CHANNELS[c.key]"></span>{{ t('sr.ch.' + c.key) }}</span>
                <span class="tabular-nums"><strong>{{ baht(c.baht) }}</strong> <span class="text-ink/60">· {{ pct(c.baht, totals.baht) }}%</span></span>
              </div>
              <div class="h-2 overflow-hidden rounded-full bg-secondary"><div class="grow-x h-full rounded-full" :class="CHANNELS[c.key]" :style="{ width: pct(c.baht, totals.baht) + '%' }"></div></div>
              <p class="mt-1 text-xs text-ink/60">{{ t('rpt.tipLine', { o: num(c.orders), u: num(c.units) }) }}</p>
            </li>
          </ul>
        </section>
        <section class="card fade-in min-w-0 p-5 lg:col-span-2">
          <h2 class="mb-4 text-base font-bold">{{ t('sr.byYear') }}</h2>
          <div class="overflow-x-auto"><table class="w-full text-sm">
            <thead class="text-xs text-ink/70"><tr><th scope="col" class="px-2 py-2 text-left">{{ t('sp.year') }}</th><th v-for="k in KEYS" :key="k" scope="col" class="px-2 py-2 text-right">{{ t('sr.ch.' + k) }}</th><th scope="col" class="px-2 py-2 text-right">{{ t('sr.total') }}</th></tr></thead>
            <tbody><tr v-for="y in byYear" :key="y.year" class="border-t border-line text-right tabular-nums"><td class="px-2 py-2 text-left font-semibold">{{ y.year }}</td><td v-for="k in KEYS" :key="k" class="px-2 py-2">{{ y[k] ? baht(y[k]) : '–' }}</td><td class="px-2 py-2 font-bold">{{ baht(y.total) }}</td></tr></tbody>
          </table></div>
          <h2 class="mb-3 mt-6 text-base font-bold">{{ t('rpt.byKind') }}</h2>
          <ul class="space-y-1.5 text-sm"><li v-for="c in cats" :key="c.key" class="flex justify-between gap-3"><span>{{ t(c.key === 'cards' ? 'rpt.kCards' : 'rpt.kBooks') }}</span><span class="tabular-nums"><strong>{{ baht(c.baht) }}</strong> <span class="text-ink/60">· {{ pct(c.baht, totals.baht) }}% · {{ t('rpt.unitsN', { n: num(c.units) }) }}</span></span></li></ul>
        </section>
      </div>
    </template>

    <section v-else-if="tab === 'checks'" class="card fade-in overflow-x-auto p-2">
      <table class="w-full min-w-160 text-sm">
        <thead class="text-left text-xs text-ink/70"><tr><th scope="col" class="px-3 py-2">{{ t('sr.where') }}</th><th scope="col" class="px-3 py-2">{{ t('sr.issue') }}</th><th scope="col" class="px-3 py-2">{{ t('sr.used') }}</th></tr></thead>
        <tbody><tr v-for="c in d.checks" :key="c.where" class="border-t border-line align-top"><td class="whitespace-nowrap px-3 py-2 font-semibold">{{ c.where }}</td><td class="px-3 py-2">{{ c.found }}</td><td class="px-3 py-2">{{ c.used }}</td></tr></tbody>
      </table>
    </section>

    <template v-else>
      <div class="flex flex-wrap items-center gap-2">
        <select v-model="f.channel" :aria-label="t('sr.channel')" class="h-10 rounded-xl border border-line bg-surface px-3 text-sm font-semibold" @change="refilter">
          <option value="all">{{ t('sr.allChannels') }}</option><option v-for="k in KEYS" :key="k" :value="k">{{ t('sr.ch.' + k) }}</option>
        </select>
        <input v-model="f.search" type="search" :placeholder="t('sr.search')" :aria-label="t('sr.search')" class="h-10 min-w-0 flex-1 rounded-xl border border-line bg-surface px-3 text-sm sm:max-w-sm" @input="onSearch">
        <span v-if="list.data.value" class="text-sm text-ink/70">{{ t('sr.found', { n: num(list.data.value.total), v: baht(list.data.value.baht) }) }}</span>
      </div>
      <ErrorState v-if="list.status.value === 'error'" @retry="list.load" />
      <div v-else-if="!list.data.value" class="card skeleton h-72"></div>
      <StateBox v-else-if="!items.length" icon="search" :title="t('sr.noLines')" />
      <template v-else>
        <div class="card overflow-x-auto p-2" :class="list.status.value === 'loading' && 'opacity-60'">
          <table class="w-full min-w-180 text-sm">
            <thead class="text-left text-xs text-ink/70"><tr>
              <th scope="col" class="px-3 py-2">{{ t('sr.date') }}</th><th scope="col" class="px-3 py-2">{{ t('sr.channel') }}</th><th scope="col" class="px-3 py-2">{{ t('sr.item') }}</th>
              <th scope="col" class="px-3 py-2 text-right">{{ t('sr.qty') }}</th><th scope="col" class="px-3 py-2 text-right">{{ t('sr.amount') }}</th><th scope="col" class="px-3 py-2">{{ t('sr.source') }}</th>
            </tr></thead>
            <tbody><tr v-for="r in items" :key="r.id" class="border-t border-line align-top">
              <td class="whitespace-nowrap px-3 py-2 tabular-nums">{{ r.sold_on }}</td>
              <td class="whitespace-nowrap px-3 py-2"><span class="inline-flex items-center gap-1.5"><span class="size-2 rounded-full" :class="CHANNELS[r.channel]"></span>{{ t('sr.ch.' + r.channel) }}</span></td>
              <td class="px-3 py-2"><span class="break-words font-medium">{{ r.title }}</span><span v-if="r.note" class="block break-words text-xs text-ink/60">{{ r.note }}</span></td>
              <td class="px-3 py-2 text-right tabular-nums">{{ r.quantity ?? '–' }}</td>
              <td class="px-3 py-2 text-right tabular-nums"><strong v-if="r.amount != null">{{ baht(r.amount) }}</strong><span v-else class="text-xs text-ink/60">{{ r.group_key[0] === 'S' ? t('sr.inOrder') : '–' }}</span></td>
              <td class="whitespace-nowrap px-3 py-2 text-xs text-ink/60">{{ t('sr.row', { s: r.source_sheet, n: r.source_row }) }}</td>
            </tr></tbody>
          </table>
        </div>
        <Pager :page="page" :pages="pages" @go="go" />
      </template>
    </template>
  </template>
</template>
