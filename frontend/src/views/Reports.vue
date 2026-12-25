<script setup>
import { collectPages } from '@/utils/pagination.js'
import { movementName } from '@/utils/lang.js'
import { computed, ref } from 'vue'
import { api } from '@/api'
import { getLang, t } from '@/i18n'
import { baht, dayKey, fmtDateTime, fmtDay, num } from '@/utils/format.js'
import { useLoader } from '@/composables/useLoader.js'
import ErrorState from '@/components/ErrorState.vue'
import Icon from '@/components/Icon.vue'
import StatCard from '@/components/StatCard.vue'

const PERIODS = [7, 30, 90]
const days = ref(30)
// year 'recent' uses the last N days; a year (and optionally a month) uses that calendar range instead
const year = ref('recent')
const month = ref('all')
const pad = (n) => String(n).padStart(2, '0')
const range = computed(() => {
  if (year.value === 'recent') return null
  const y = Number(year.value)
  if (month.value === 'all') return { from: `${y}-01-01`, to: `${y}-12-31` }
  const m = Number(month.value)
  return { from: `${y}-${pad(m)}-01`, to: `${y}-${pad(m)}-${pad(new Date(y, m, 0).getDate())}` }
})
const windowParams = () => range.value ?? { days: days.value }
const monthName = (m) => new Intl.DateTimeFormat(getLang(), { month: 'long' }).format(new Date(2000, m - 1, 1))
function setYear() { if (year.value === 'recent') month.value = 'all'; report.load() }
const kind = ref('all') // all | books | cards: filters every section of the report
const KINDS = [['all', 'tab.all'], ['books', 'sum.books'], ['cards', 'sum.cards']]
const print = () => window.print()

const report = useLoader(async (signal) => {
  const [all, mv, moves, loc, money] = await Promise.all([
    api.summary(signal), api.movementsSummary(windowParams(), signal),
    collectPages(api.listMovements, { ...windowParams(), limit: 1000 }, signal),
    api.locationsSummary(signal), api.movementsFinance(windowParams(), signal),
  ])
  return { all, mv, moves, loc, money }
})
report.load()

// per-day received/issued units, top issued items and units by category, aggregated in the browser
const monthKey = (d) => dayKey(d).slice(0, 7)
function aggregate(items, n, r) {
  const buckets = new Map()
  const byMonth = !!r && r.from.endsWith('-01-01') && r.to.endsWith('-12-31')
  const keyOf = byMonth ? monthKey : dayKey
  if (byMonth) {
    const y = Number(r.from.slice(0, 4))
    for (let m = 0; m < 12; m++) { const d = new Date(y, m, 1); buckets.set(monthKey(d), { date: d, label: monthKey(d), in: 0, out: 0 }) }
  } else if (r) {
    const [y, m] = r.from.split('-').map(Number)
    for (let i = 1; i <= Number(r.to.slice(8)); i++) { const d = new Date(y, m - 1, i); buckets.set(dayKey(d), { date: d, label: fmtDay(d), in: 0, out: 0 }) }
  } else {
    const today = new Date(); today.setHours(0, 0, 0, 0)
    for (let i = n - 1; i >= 0; i--) { const d = new Date(today); d.setDate(d.getDate() - i); buckets.set(dayKey(d), { date: d, label: fmtDay(d), in: 0, out: 0 }) }
  }
  const top = new Map(), cats = new Map()
  let received = 0, issued = 0
  for (const m of items) {
    if (m.quantity == null) continue
    const b = buckets.get(keyOf(new Date(m.at)))
    const q = Math.abs(m.quantity)
    if (m.activity === 'receive') { received += q; if (b) b.in += q }
    else if (m.activity === 'issue') {
      issued += q; if (b) b.out += q
      const nm = movementName(m)
      top.set(nm, (top.get(nm) ?? 0) + q)
      cats.set(m.category, (cats.get(m.category) ?? 0) + q)
    }
  }
  const rank = (map, k) => [...map].sort((a, b) => b[1] - a[1]).slice(0, k)
  return { daily: [...buckets.values()], byMonth, received, issued, top: rank(top, 5), cats: rank(cats, 5) }
}

const loading = computed(() => report.status.value === 'loading')
const d = computed(() => report.data.value)
const kinds = computed(() => (kind.value === 'all' ? ['books', 'cards'] : [kind.value]))
const moves = computed(() => (d.value?.moves ?? []).filter((m) => kinds.value.includes(m.item_kind)))
const A = computed(() => (d.value ? aggregate(moves.value, days.value, range.value) : null))
const years = computed(() => [...new Set([new Date().getFullYear(), ...(d.value?.mv.years ?? [])])].sort((a, b) => b - a))
const periodLabel = computed(() => (range.value ? (month.value === 'all' ? year.value : `${year.value}-${pad(month.value)} · ${monthName(Number(month.value))}`) : t('mv.days' + days.value)))
const movesTotal = computed(() => (kind.value === 'all' ? d.value?.mv.total : moves.value.length))
// money rows: one per kind shown, plus a total row when both are shown
const FIN_KEYS = ['received', 'receive_cost', 'received_unpriced', 'sold', 'sales', 'sold_unpriced', 'issued_other']
const fin = computed(() => {
  const m = d.value?.money
  if (!m) return null
  const rows = kinds.value.map((k) => ({ key: k, label: t('sum.' + k), ...m[k] }))
  const total = { key: 'total', label: t('rp.total') }
  for (const f of FIN_KEYS) total[f] = rows.reduce((s, r) => s + (r[f] ?? 0), 0)
  return { rows, total }
})
const attention = computed(() => (d.value ? ['low_stock', 'out_of_stock'].reduce((s, k) => s + kinds.value.reduce((n, x) => n + (d.value.all[x]?.[k] ?? 0), 0), 0) : null))
const maxDaily = computed(() => Math.max(1, ...(A.value?.daily ?? []).flatMap((x) => [x.in, x.out])))
const hasDaily = computed(() => A.value?.daily.some((x) => x.in || x.out))
// hover / tap / arrow keys on the daily chart: one readout for the whole day (or month), both series
const hot = ref(-1)
const hotDay = computed(() => A.value?.daily[hot.value] ?? null)
const tipLeft = computed(() => `${((hot.value + 0.5) / (A.value?.daily.length || 1)) * 100}%`)
// the readout sits beside the column, never over its bars: right of it on the left half, left of it on the right half
const tipShift = computed(() => { const n = A.value?.daily.length || 1; return (hot.value + 0.5) / n < 0.5 ? 'calc(0% + 10px)' : 'calc(-100% - 10px)' })
function chartKey(e) {
  const n = A.value?.daily.length ?? 0
  if (!n) return
  const step = { ArrowRight: 1, ArrowLeft: -1 }[e.key]
  if (e.key === 'Home') hot.value = 0
  else if (e.key === 'End') hot.value = n - 1
  else if (step) hot.value = hot.value < 0 ? n - 1 : Math.min(n - 1, Math.max(0, hot.value + step))
  else if (e.key === 'Escape') { hot.value = -1; return } else return
  e.preventDefault()
}
const seg = [['in_stock', 'bg-success', 'status.in'], ['low_stock', 'bg-warning', 'status.low'], ['out_of_stock', 'bg-danger', 'status.out'], ['not_counted', 'bg-slate-500', 'status.notCounted']]
// stock bars: point at a segment (or its legend entry, or arrow through it) to see its count and share
const stockHot = ref(null) // { label: kind label, key: segment key }
const segParts = (s) => { let at = 0; return seg.filter(([k]) => s?.[k]).map(([k, c, l]) => { const w = s[k] / s.total; const part = { k, c, l, n: s[k], from: at, w }; at += w; return part }) }
function stockPoint(e, label, s) {
  const r = e.currentTarget.getBoundingClientRect()
  const x = (e.clientX - r.left) / r.width
  const part = segParts(s).find((p) => x < p.from + p.w) ?? segParts(s).at(-1)
  stockHot.value = part ? { label, key: part.k } : null
}
function stockKey(e, label, s) {
  const parts = segParts(s)
  const step = { ArrowRight: 1, ArrowLeft: -1 }[e.key]
  if (e.key === 'Escape') { stockHot.value = null; return }
  if (!step || !parts.length) return
  e.preventDefault()
  const i = stockHot.value?.label === label ? parts.findIndex((p) => p.k === stockHot.value.key) : -1
  stockHot.value = { label, key: parts[(i + step + parts.length) % parts.length].k }
}
const stockTip = (label, s) => {
  if (stockHot.value?.label !== label) return null
  const p = segParts(s).find((x) => x.k === stockHot.value.key)
  if (!p) return null
  const mid = p.from + p.w / 2
  return { ...p, pct: Math.round(p.w * 1000) / 10, left: mid * 100 + '%', shift: mid < 0.15 ? '0%' : mid > 0.85 ? '-100%' : '-50%' }
}
</script>

<template>
  <div class="flex flex-wrap items-start gap-3">
    <div class="min-w-0">
      <h1 class="flex items-center gap-2 text-2xl font-bold"><Icon name="chart" :size="28" />{{ t('nav.reports') }}</h1>
      <p class="mt-1 text-sm text-ink/70">{{ t('rp.subtitle') }}</p>
    </div>
    <div class="ml-auto flex flex-wrap items-center gap-2 print:hidden">
      <div role="tablist" :aria-label="t('rp.kind')" class="flex rounded-xl border border-line bg-surface p-0.5">
        <button v-for="[k, l] in KINDS" :key="k" type="button" role="tab" :aria-selected="kind === k" class="min-h-9 rounded-lg px-3 text-sm font-semibold transition-colors" :class="kind === k ? 'bg-primary text-white' : 'text-ink/70 hover:bg-secondary'" @click="kind = k">{{ t(l) }}</button>
      </div>
      <label class="flex items-center gap-2 rounded-xl border border-line bg-surface px-3 text-sm font-medium"><Icon name="calendar" :size="18" />{{ t('sp.year') }}:
        <select v-model="year" class="h-10 bg-transparent pr-1 font-semibold focus:outline-none" @change="setYear"><option value="recent">{{ t('rp.recent') }}</option><option v-for="y in years" :key="y" :value="String(y)">{{ y }}</option></select>
      </label>
      <label v-if="year === 'recent'" class="flex items-center gap-2 rounded-xl border border-line bg-surface px-3 text-sm font-medium">{{ t('mv.period') }}:
        <select v-model.number="days" class="h-10 bg-transparent pr-1 font-semibold focus:outline-none" @change="report.load()"><option v-for="p in PERIODS" :key="p" :value="p">{{ t('mv.days' + p) }}</option></select>
      </label>
      <label v-else class="flex items-center gap-2 rounded-xl border border-line bg-surface px-3 text-sm font-medium">{{ t('sp.month') }}:
        <select v-model="month" class="h-10 bg-transparent pr-1 font-semibold focus:outline-none" @change="report.load()"><option value="all">{{ t('rp.wholeYear') }}</option><option v-for="m in 12" :key="m" :value="String(m)">{{ pad(m) }} · {{ monthName(m) }}</option></select>
      </label>
      <button type="button" class="btn btn-primary" @click="print"><Icon name="download" :size="16" />{{ t('rp.print') }}</button>
    </div>
  </div>
  <p class="hidden text-sm print:block">{{ t('rp.generated') }}: {{ fmtDateTime(new Date()) }} · {{ periodLabel }} · {{ t(KINDS.find((x) => x[0] === kind)[1]) }}</p>

  <ErrorState v-if="report.status.value === 'error'" @retry="report.load()" />
  <div v-else class="space-y-5">
    <div class="grid grid-cols-1 gap-4 min-[480px]:grid-cols-2 xl:grid-cols-4">
      <StatCard tone="success" ic="download" :label="t('rp.qtyIn')" :value="A?.received" :unit="t('rp.units')" :loading="loading" />
      <StatCard tone="danger" ic="upload" :label="t('rp.qtyOut')" :value="A?.issued" :unit="t('rp.units')" :loading="loading" />
      <StatCard tone="primary" ic="trend" :label="t('mv.statTotal')" :value="movesTotal" :unit="t('unit.items')" :change="kind === 'all' ? d?.mv.total_change_pct ?? undefined : undefined" :loading="loading" />
      <StatCard tone="warning" :label="t('rp.attention')" :value="attention" :unit="t('unit.items')" :to="kind === 'cards' ? '/cards' : '/books'" :loading="loading" />
    </div>
    <section v-if="fin" class="card p-5">
      <div class="mb-3 flex flex-wrap items-baseline justify-between gap-2">
        <h2 class="text-base font-bold">{{ t('rp.financeTitle') }}</h2>
        <p class="text-xs text-ink/60">{{ t('rp.financeNote') }}</p>
      </div>
      <div class="mb-4 grid gap-3 sm:grid-cols-2">
        <div class="rounded-xl border border-line bg-success/5 px-4 py-3">
          <p class="text-sm text-ink/70">{{ t('rp.costIn') }}</p>
          <p class="text-2xl font-bold tabular-nums text-success">{{ baht(fin.total.receive_cost) }}</p>
          <p class="text-xs text-ink/60">{{ num(fin.total.received) }} {{ t('rp.units') }}<template v-if="fin.total.received_unpriced"> · {{ t('rp.unpriced', { n: num(fin.total.received_unpriced) }) }}</template></p>
        </div>
        <div class="rounded-xl border border-line bg-primary/5 px-4 py-3">
          <p class="text-sm text-ink/70">{{ t('rp.salesOut') }}</p>
          <p class="text-2xl font-bold tabular-nums text-primary">{{ baht(fin.total.sales) }}</p>
          <p class="text-xs text-ink/60">{{ num(fin.total.sold) }} {{ t('rp.units') }}<template v-if="fin.total.sold_unpriced"> · {{ t('rp.unpriced', { n: num(fin.total.sold_unpriced) }) }}</template></p>
        </div>
      </div>
      <div class="overflow-x-auto">
        <table class="w-full min-w-[32rem] text-sm">
          <thead class="bg-secondary/40 text-xs text-ink/70">
            <tr>
              <th scope="col" class="rounded-l-lg px-3 py-2 text-left">{{ t('rp.colKind') }}</th>
              <th scope="col" class="px-3 py-2 text-right">{{ t('rp.colReceived') }}</th>
              <th scope="col" class="px-3 py-2 text-right">{{ t('rp.costIn') }}</th>
              <th scope="col" class="px-3 py-2 text-right">{{ t('rp.colSold') }}</th>
              <th scope="col" class="rounded-r-lg px-3 py-2 text-right">{{ t('rp.salesOut') }}</th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="r in fin.rows.length > 1 ? [...fin.rows, fin.total] : fin.rows" :key="r.key" class="border-b border-line last:border-0" :class="r.key === 'total' ? 'font-semibold' : ''">
              <th scope="row" class="px-3 py-2.5 text-left font-semibold">{{ r.label }}</th>
              <td class="px-3 py-2.5 text-right tabular-nums">{{ num(r.received) }}</td>
              <td class="px-3 py-2.5 text-right tabular-nums">{{ baht(r.receive_cost) }}</td>
              <td class="px-3 py-2.5 text-right tabular-nums">{{ num(r.sold) }}</td>
              <td class="px-3 py-2.5 text-right tabular-nums">{{ baht(r.sales) }}</td>
            </tr>
          </tbody>
        </table>
      </div>
      <p v-if="fin.total.issued_other" class="mt-2 text-xs text-ink/60">{{ t('rp.otherIssued', { n: num(fin.total.issued_other) }) }}</p>
    </section>
    <div v-if="loading" class="card skeleton h-64"></div>
    <template v-else>
      <div class="fade-in grid gap-5 lg:grid-cols-3">
        <section class="card p-5 lg:col-span-2">
          <h2 class="mb-4 text-base font-bold">{{ t(A?.byMonth ? 'rp.monthlyTitle' : 'rp.dailyTitle') }}</h2>
          <p v-if="!hasDaily" class="py-8 text-center text-sm text-ink/60">{{ t('rp.noData') }}</p>
          <template v-else>
            <div class="mb-3 flex flex-wrap gap-4 text-xs text-ink/80">
              <span class="flex items-center gap-1.5"><span class="h-2.5 w-2.5 rounded-full bg-success"></span>{{ t('mv.statIn') }}</span>
              <span class="flex items-center gap-1.5"><span class="h-2.5 w-2.5 rounded-full bg-danger"></span>{{ t('mv.statOut') }}</span>
              <span class="ml-auto">{{ t(A.byMonth ? 'rp.peakMonth' : 'rp.peak') }}: {{ num(maxDaily) }}</span>
            </div>
            <div class="relative">
              <div class="flex h-48 items-end gap-px rounded-sm border-b border-line focus:outline-none focus-visible:ring-2 focus-visible:ring-primary/40" tabindex="0" role="group"
                :aria-label="t('rp.chartHelp', { title: t(A.byMonth ? 'rp.monthlyTitle' : 'rp.dailyTitle') })"
                @keydown="chartKey" @focus="hot < 0 && (hot = A.daily.length - 1)" @blur="hot = -1" @pointerleave="hot = -1">
                <div v-for="(x, i) in A.daily" :key="x.label" class="flex h-full min-w-0 flex-1 items-end justify-center gap-px rounded-t-sm transition-colors"
                  :class="hot === i && 'bg-ink/[0.07]'" @pointerenter="hot = i" @pointerdown="hot = i">
                  <span class="grow-y w-full max-w-3 rounded-t bg-success" :style="{ height: (x.in / maxDaily) * 100 + '%' }"></span>
                  <span class="grow-y w-full max-w-3 rounded-t bg-danger" :style="{ height: (x.out / maxDaily) * 100 + '%' }"></span>
                </div>
              </div>
              <div v-if="hotDay" class="tip-in pointer-events-none absolute top-0 z-10 min-w-32 rounded-lg border border-line bg-surface px-3 py-2 text-xs shadow-[var(--shadow-card)]"
                :style="{ left: tipLeft, transform: `translateX(${tipShift})` }" role="status" aria-live="polite">
                <p class="mb-1 font-medium text-ink/70">{{ hotDay.label }}</p>
                <p class="flex items-center gap-2"><span class="h-0.5 w-3 rounded bg-success"></span><strong class="tabular-nums text-sm">{{ num(hotDay.in) }}</strong><span class="text-ink/70">{{ t('mv.statIn') }}</span></p>
                <p class="flex items-center gap-2"><span class="h-0.5 w-3 rounded bg-danger"></span><strong class="tabular-nums text-sm">{{ num(hotDay.out) }}</strong><span class="text-ink/70">{{ t('mv.statOut') }}</span></p>
              </div>
            </div>
            <div class="mt-1 flex justify-between text-xs text-ink/60"><span>{{ A.daily[0].label }}</span><span>{{ A.daily[Math.floor(A.daily.length / 2)].label }}</span><span>{{ A.daily[A.daily.length - 1].label }}</span></div>
          </template>
        </section>
        <section class="card p-5">
          <h2 class="mb-4 text-base font-bold">{{ t('rp.stockTitle') }}</h2>
          <div class="space-y-5">
            <div v-for="[label, s] in kinds.map((k) => [t('sum.' + k), d.all[k]])" :key="label">
              <div class="mb-1.5 flex justify-between text-sm"><span class="font-semibold">{{ label }}</span><span class="text-ink/70">{{ num(s?.total) }} {{ t('unit.items') }}</span></div>
              <div v-if="s?.total" class="relative">
                <!-- the hit area is taller than the 16px bar, and a sliver of a segment is found by where the pointer is -->
                <div class="-my-1.5 rounded-full py-1.5 focus:outline-none focus-visible:ring-2 focus-visible:ring-primary/40" tabindex="0" role="group"
                  :aria-label="t('rp.stockHelp', { label })" @pointermove="stockPoint($event, label, s)" @pointerdown="stockPoint($event, label, s)"
                  @pointerleave="stockHot = null" @keydown="stockKey($event, label, s)" @blur="stockHot = null">
                  <div class="grow-x flex h-4 gap-0.5 overflow-hidden rounded-full bg-secondary">
                    <span v-for="p in segParts(s)" :key="p.k" class="transition-opacity" :class="[p.c, stockHot?.label === label && stockHot.key !== p.k && 'opacity-35']" :style="{ width: p.w * 100 + '%' }"></span>
                  </div>
                </div>
                <div v-if="stockTip(label, s)" class="tip-in pointer-events-none absolute top-full z-10 mt-2 whitespace-nowrap rounded-lg border border-line bg-surface px-3 py-2 text-xs shadow-[var(--shadow-card)]"
                  :style="{ left: stockTip(label, s).left, transform: `translateX(${stockTip(label, s).shift})` }" role="status" aria-live="polite">
                  <p class="flex items-center gap-2"><span class="h-0.5 w-3 rounded" :class="stockTip(label, s).c"></span><span class="text-ink/70">{{ t(stockTip(label, s).l) }}</span></p>
                  <p class="mt-0.5"><strong class="text-sm tabular-nums">{{ num(stockTip(label, s).n) }}</strong> {{ t('unit.items') }} <span class="text-ink/60">· {{ stockTip(label, s).pct }}%</span></p>
                </div>
              </div>
              <div v-else class="h-4 rounded-full bg-secondary"></div>
              <ul class="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-xs text-ink/80"><li v-for="[k, c, l] in seg" :key="k" class="flex items-center gap-1.5 rounded"
                :class="stockHot?.label === label && stockHot.key === k && 'font-semibold text-ink'" @pointerenter="s?.[k] && (stockHot = { label, key: k })" @pointerleave="stockHot = null"><span class="h-2.5 w-2.5 rounded-full" :class="c"></span>{{ t(l) }} {{ num(s?.[k]) }}</li></ul>
            </div>
          </div>
        </section>
      </div>
      <div class="grid gap-5 lg:grid-cols-3">
        <section v-for="[title, rows] in [[t('rp.topIssued'), A.top], [t('rp.byCategory'), A.cats]]" :key="title" class="card p-5">
          <h2 class="mb-4 text-base font-bold">{{ title }}</h2>
          <p v-if="!rows.length" class="py-8 text-center text-sm text-ink/60">{{ t('rp.noData') }}</p>
          <ol v-else class="space-y-3">
            <li v-for="([name, v], i) in rows" :key="name">
              <div class="mb-1 flex justify-between gap-3 text-sm"><span class="truncate font-medium"><span class="mr-2 text-ink/60">{{ i + 1 }}.</span>{{ name }}</span><span class="shrink-0 font-semibold">{{ num(v) }}</span></div>
              <div class="h-2 overflow-hidden rounded-full bg-secondary"><div class="grow-x h-full rounded-full bg-primary" :style="{ width: (v / rows[0][1]) * 100 + '%' }"></div></div>
            </li>
          </ol>
        </section>
        <section class="card p-5">
          <h2 class="mb-4 text-base font-bold">{{ t('rp.others') }}</h2>
          <div v-for="[label, v, tot] in [[t('loc.statActive'), d.loc.active, d.loc.total], [t('loc.statEmpty'), d.loc.empty, d.loc.total]]" :key="label"
            class="flex items-center justify-between border-b border-line py-2 text-sm last:border-0">
            <span class="text-ink/80">{{ label }}</span><span class="font-semibold">{{ num(v) }}<span class="font-normal text-ink/60"> / {{ num(tot) }}</span></span>
          </div>
        </section>
      </div>
    </template>
  </div>
</template>
