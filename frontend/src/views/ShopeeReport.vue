<script setup>
import { computed, ref } from 'vue'
import { RouterLink } from 'vue-router'
import { api } from '@/api'
import { getLang, t } from '@/i18n'
import { num } from '@/utils/format.js'
import { localized } from '@/utils/lang.js'
import { useLoader } from '@/composables/useLoader.js'
import ErrorState from '@/components/ErrorState.vue'
import Icon from '@/components/Icon.vue'
import StatCard from '@/components/StatCard.vue'
import StateBox from '@/components/StateBox.vue'

// Shopee sales over time, read from the order emails (stock is not involved).
const year = ref('all')
const report = useLoader((signal) => api.shopeeReport(year.value === 'all' ? {} : { year: year.value }, signal))
report.load()

const d = computed(() => report.data.value)
const loading = computed(() => report.status.value === 'loading')
const pad = (n) => String(n).padStart(2, '0')
const baht = (v) => '฿' + num(Math.round(v ?? 0))

// one bar per month: the 12 months of the chosen year, or every month from the first sale to the last
const months = computed(() => {
  const rows = d.value?.months ?? []
  const by = new Map(rows.map((r) => [r.month, r]))
  let keys = []
  if (d.value?.year) keys = Array.from({ length: 12 }, (_, i) => `${d.value.year}-${pad(i + 1)}`)
  else if (rows.length) {
    let [y, m] = rows[0].month.split('-').map(Number)
    const last = rows.at(-1).month
    for (let k = `${y}-${pad(m)}`; k <= last; m === 12 ? (y++, m = 1) : m++, k = `${y}-${pad(m)}`) keys.push(k)
  }
  return keys.map((k) => by.get(k) ?? { month: k, orders: 0, cancelled: 0, units: 0, baht: 0 })
})
const sum = (k) => months.value.reduce((s, m) => s + m[k], 0)
const totals = computed(() => {
  const orders = sum('orders'), cancelled = sum('cancelled')
  return { baht: sum('baht'), orders, units: sum('units'), cancelled, avg: orders ? sum('baht') / orders : null, cancelPct: orders + cancelled ? Math.round((cancelled / (orders + cancelled)) * 1000) / 10 : 0 }
})
const monthLabel = (k) => {
  const [y, m] = k.split('-').map(Number)
  return new Intl.DateTimeFormat(getLang(), d.value?.year ? { month: 'short' } : { month: 'short', year: '2-digit' }).format(new Date(y, m - 1, 1))
}
const monthLong = (k) => { const [y, m] = k.split('-').map(Number); return new Intl.DateTimeFormat(getLang(), { month: 'long', year: 'numeric' }).format(new Date(y, m - 1, 1)) }
const peak = computed(() => Math.max(1, ...months.value.map((m) => m.baht)))
const best = computed(() => months.value.reduce((b, m) => (m.baht > (b?.baht ?? 0) ? m : b), null))

// hover / tap / arrow keys on the chart: one readout per month, beside the bar
const hot = ref(-1)
const hotMonth = computed(() => months.value[hot.value] ?? null)
const tipLeft = computed(() => `${((hot.value + 0.5) / (months.value.length || 1)) * 100}%`)
const tipShift = computed(() => ((hot.value + 0.5) / (months.value.length || 1) < 0.5 ? 'calc(0% + 10px)' : 'calc(-100% - 10px)'))
function chartKey(e) {
  const n = months.value.length
  if (!n) return
  const step = { ArrowRight: 1, ArrowLeft: -1 }[e.key]
  if (e.key === 'Home') hot.value = 0
  else if (e.key === 'End') hot.value = n - 1
  else if (step) hot.value = hot.value < 0 ? n - 1 : Math.min(n - 1, Math.max(0, hot.value + step))
  else if (e.key === 'Escape') { hot.value = -1; return } else return
  e.preventDefault()
}
const asTable = ref(false)

const KIND = { books: ['rpt.kBooks', 'bg-primary'], cards: ['rpt.kCards', 'bg-violet-500'], other: ['rpt.kOther', 'bg-slate-500'] }
const kinds = computed(() => {
  const k = d.value?.kinds ?? {}
  const total = Object.values(k).reduce((s, x) => s + x.baht, 0) || 1
  return Object.keys(KIND).map((key) => ({ key, ...(k[key] ?? { units: 0, baht: 0 }), share: (k[key]?.baht ?? 0) / total }))
})
const top = computed(() => d.value?.top ?? [])
const topName = (g) => (g.set_id ? localized(g, 'title') : g.title)
const years = computed(() => d.value?.years ?? [])
const hasSales = computed(() => totals.value.orders > 0)
</script>

<template>
  <div class="flex flex-wrap items-start gap-3">
    <div class="min-w-0">
      <h1 class="flex items-center gap-2 text-2xl font-bold"><Icon name="chart" :size="26" />{{ t('rpt.title') }}</h1>
      <p class="mt-1 max-w-3xl text-sm text-ink/70">{{ t('rpt.subtitle') }}</p>
    </div>
    <div class="ml-auto flex items-center gap-2">
      <select v-model="year" :aria-label="t('sp.year')" class="h-10 rounded-xl border border-line bg-surface px-3 pr-2 text-sm font-semibold" @change="hot = -1; report.load()">
        <option value="all">{{ t('rpt.allTime') }}</option>
        <option v-for="y in years" :key="y" :value="String(y)">{{ y }}</option>
      </select>
      <RouterLink to="/shopee" class="btn"><Icon name="chevronLeft" :size="16" />{{ t('nav.shopee') }}</RouterLink>
    </div>
  </div>

  <ErrorState v-if="report.status.value === 'error'" @retry="report.load" />
  <template v-else>
    <div class="grid grid-cols-2 gap-2.5 lg:grid-cols-4">
      <StatCard compact tone="success" ic="money" :label="t('rpt.sales')" :value="Math.round(totals.baht)" :unit="t('is.baht')" :loading="loading" />
      <StatCard compact tone="primary" ic="box" :label="t('rpt.orders')" :value="totals.orders" :unit="t('sp.orders')" :sub="t('rpt.avg', { v: totals.avg == null ? '–' : baht((totals.avg)) })" :loading="loading" />
      <StatCard compact tone="purple" ic="book" :label="t('rpt.units')" :value="totals.units" :unit="t('unit.items')" :loading="loading" />
      <StatCard compact tone="danger" ic="x" :label="t('rpt.cancelled')" :value="totals.cancelled" :unit="t('sp.orders')" :sub="t('rpt.cancelPct', { v: totals.cancelPct })" :loading="loading" />
    </div>

    <div v-if="loading && !d" class="card skeleton h-72"></div>
    <StateBox v-else-if="!hasSales" icon="chart" :title="t('rpt.emptyTitle')" :body="t('rpt.emptyBody')" />
    <template v-else>
      <section class="card fade-in min-w-0 p-5">
        <div class="mb-3 flex flex-wrap items-center gap-x-4 gap-y-1">
          <h2 class="text-base font-bold">{{ t('rpt.byMonth') }}</h2>
          <span v-if="best" class="text-xs text-ink/70">{{ t('rpt.best', { m: monthLong(best.month), v: baht((best.baht)) }) }}</span>
          <button type="button" class="ml-auto text-sm font-semibold text-primary hover:underline" :aria-pressed="asTable" @click="asTable = !asTable">{{ t(asTable ? 'rpt.showChart' : 'rpt.showTable') }}</button>
        </div>
        <div v-if="!asTable" class="relative">
          <div class="flex h-56 items-end gap-0.5 border-b border-line focus:outline-none focus-visible:ring-2 focus-visible:ring-primary/40" tabindex="0" role="group"
            :aria-label="t('rpt.chartHelp')" @keydown="chartKey" @focus="hot < 0 && (hot = months.length - 1)" @blur="hot = -1" @pointerleave="hot = -1">
            <div v-for="(m, i) in months" :key="m.month" class="flex h-full min-w-0 flex-1 items-end justify-center rounded-t-sm transition-colors"
              :class="hot === i && 'bg-ink/[0.07]'" @pointerenter="hot = i" @pointerdown="hot = i">
              <span class="grow-y w-full max-w-6 rounded-t bg-primary transition-opacity" :class="hot >= 0 && hot !== i && 'opacity-60'"
                :style="{ height: (m.baht / peak) * 100 + '%', minHeight: m.baht ? '2px' : '0' }"></span>
            </div>
          </div>
          <div v-if="hotMonth" class="tip-in pointer-events-none absolute top-0 z-10 min-w-36 rounded-lg border border-line bg-surface px-3 py-2 text-xs shadow-[var(--shadow-card)]"
            :style="{ left: tipLeft, transform: `translateX(${tipShift})` }" role="status" aria-live="polite">
            <p class="mb-1 font-medium text-ink/70">{{ monthLong(hotMonth.month) }}</p>
            <p><strong class="text-sm tabular-nums">{{ baht((hotMonth.baht)) }}</strong></p>
            <p class="text-ink/70">{{ t('rpt.tipLine', { o: num(hotMonth.orders), u: num(hotMonth.units) }) }}</p>
            <p v-if="hotMonth.cancelled" class="text-ink/60">{{ t('rpt.tipCancel', { n: num(hotMonth.cancelled) }) }}</p>
          </div>
          <div class="mt-1 flex justify-between text-xs text-ink/60">
            <span>{{ monthLabel(months[0].month) }}</span><span>{{ monthLabel(months[Math.floor(months.length / 2)].month) }}</span><span>{{ monthLabel(months.at(-1).month) }}</span>
          </div>
        </div>
        <div v-else class="max-h-96 overflow-auto rounded-lg border border-line">
          <table class="w-full text-sm">
            <thead class="sticky top-0 bg-surface text-left text-xs text-ink/70"><tr>
              <th scope="col" class="px-3 py-2">{{ t('rpt.month') }}</th><th scope="col" class="px-3 py-2 text-right">{{ t('rpt.orders') }}</th>
              <th scope="col" class="px-3 py-2 text-right">{{ t('rpt.units') }}</th><th scope="col" class="px-3 py-2 text-right">{{ t('rpt.sales') }}</th>
              <th scope="col" class="px-3 py-2 text-right">{{ t('rpt.cancelled') }}</th>
            </tr></thead>
            <tbody>
              <tr v-for="m in [...months].reverse()" :key="m.month" class="border-t border-line">
                <td class="px-3 py-1.5">{{ monthLong(m.month) }}</td><td class="px-3 py-1.5 text-right tabular-nums">{{ num(m.orders) }}</td>
                <td class="px-3 py-1.5 text-right tabular-nums">{{ num(m.units) }}</td><td class="px-3 py-1.5 text-right font-semibold tabular-nums">{{ baht((m.baht)) }}</td>
                <td class="px-3 py-1.5 text-right tabular-nums text-ink/70">{{ num(m.cancelled) }}</td>
              </tr>
            </tbody>
          </table>
        </div>
      </section>

      <div class="grid gap-4 lg:grid-cols-3">
        <section class="card fade-in min-w-0 p-5">
          <h2 class="mb-4 text-base font-bold">{{ t('rpt.byKind') }}</h2>
          <ul class="space-y-4">
            <li v-for="k in kinds" :key="k.key">
              <div class="mb-1.5 flex items-baseline justify-between gap-2 text-sm">
                <span class="flex items-center gap-2 font-semibold"><span class="size-2.5 rounded-full" :class="KIND[k.key][1]"></span>{{ t(KIND[k.key][0]) }}</span>
                <span class="tabular-nums"><strong>{{ baht((k.baht)) }}</strong> <span class="text-ink/60">· {{ Math.round(k.share * 1000) / 10 }}%</span></span>
              </div>
              <div class="h-2 overflow-hidden rounded-full bg-secondary"><div class="grow-x h-full rounded-full" :class="KIND[k.key][1]" :style="{ width: k.share * 100 + '%' }"></div></div>
              <p class="mt-1 text-xs text-ink/60">{{ t('rpt.unitsN', { n: num(k.units) }) }}</p>
            </li>
          </ul>
          <p class="mt-4 text-xs text-ink/60">{{ t('rpt.kindHelp') }}</p>
        </section>

        <section class="card fade-in min-w-0 p-5 lg:col-span-2">
          <h2 class="mb-4 text-base font-bold">{{ t('rpt.top') }}</h2>
          <ol class="space-y-3">
            <li v-for="(g, i) in top" :key="(g.set_id ?? g.title) + i">
              <div class="mb-1 flex items-baseline justify-between gap-3 text-sm">
                <span class="min-w-0 truncate font-medium" :title="topName(g)"><span class="mr-2 text-ink/60">{{ i + 1 }}.</span>{{ topName(g) }}</span>
                <span class="shrink-0 tabular-nums"><strong>{{ baht((g.baht)) }}</strong> <span class="text-xs text-ink/60">· {{ t('rpt.topLine', { u: num(g.units), o: num(g.orders) }) }}</span></span>
              </div>
              <div class="h-2 overflow-hidden rounded-full bg-secondary"><div class="grow-x h-full rounded-full" :class="KIND[g.kind][1]" :style="{ width: (g.baht / top[0].baht) * 100 + '%' }"></div></div>
            </li>
          </ol>
        </section>
      </div>
    </template>
  </template>
</template>
