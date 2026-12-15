<script setup>
import { collectPages } from '@/utils/pagination.js'
import { movementName } from '@/utils/lang.js'
import { computed, ref } from 'vue'
import { api } from '@/api'
import { t } from '@/i18n'
import { dayKey, fmtDay, num } from '@/utils/format.js'
import { useLoader } from '@/composables/useLoader.js'
import ErrorState from '@/components/ErrorState.vue'
import Icon from '@/components/Icon.vue'
import StatCard from '@/components/StatCard.vue'

const PERIODS = [7, 30, 90]
const days = ref(30)
const print = () => window.print()

const report = useLoader(async (signal) => {
  const [all, mv, moves, loc, sets] = await Promise.all([
    api.summary(signal), api.movementsSummary({ days: days.value }, signal),
    collectPages(api.listMovements, { days: days.value, limit: 1000 }, signal),
    api.locationsSummary(signal), api.setsSummary(signal),
  ])
  return { all, mv, moves, loc, sets }
})
report.load()

// per-day received/issued units, top issued items and units by category, aggregated in the browser
function aggregate(items, n) {
  const buckets = new Map()
  const today = new Date(); today.setHours(0, 0, 0, 0)
  for (let i = n - 1; i >= 0; i--) { const d = new Date(today); d.setDate(d.getDate() - i); buckets.set(dayKey(d), { date: d, in: 0, out: 0 }) }
  const top = new Map(), cats = new Map()
  let received = 0, issued = 0
  for (const m of items) {
    if (m.quantity == null) continue
    const b = buckets.get(dayKey(new Date(m.at)))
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
  return { daily: [...buckets.values()], received, issued, top: rank(top, 5), cats: rank(cats, 5) }
}

const loading = computed(() => report.status.value === 'loading')
const d = computed(() => report.data.value)
const A = computed(() => (d.value ? aggregate(d.value.moves, days.value) : null))
const attention = computed(() => (d.value ? ['low_stock', 'out_of_stock'].reduce((s, k) => s + (d.value.all.books?.[k] ?? 0) + (d.value.all.cards?.[k] ?? 0), 0) : null))
const maxDaily = computed(() => Math.max(1, ...(A.value?.daily ?? []).flatMap((x) => [x.in, x.out])))
const hasDaily = computed(() => A.value?.daily.some((x) => x.in || x.out))
const seg = [['in_stock', 'bg-success', 'status.in'], ['low_stock', 'bg-warning', 'status.low'], ['out_of_stock', 'bg-danger', 'status.out'], ['not_counted', 'bg-slate-500', 'status.notCounted']]
</script>

<template>
  <div class="flex flex-wrap items-start gap-3">
    <div class="min-w-0">
      <h1 class="flex items-center gap-2 text-2xl font-bold"><Icon name="chart" :size="28" />{{ t('nav.reports') }}</h1>
      <p class="mt-1 text-sm text-ink/70">{{ t('rp.subtitle') }}</p>
    </div>
    <div class="ml-auto flex flex-wrap items-center gap-2 print:hidden">
      <label class="flex items-center gap-2 rounded-xl border border-line bg-surface px-3 text-sm font-medium"><Icon name="calendar" :size="18" />{{ t('mv.period') }}:
        <select v-model.number="days" class="h-11 bg-transparent pr-1 font-semibold focus:outline-none" @change="report.load()"><option v-for="p in PERIODS" :key="p" :value="p">{{ t('mv.days' + p) }}</option></select>
      </label>
      <button type="button" class="btn btn-primary" @click="print"><Icon name="download" :size="16" />{{ t('rp.print') }}</button>
    </div>
  </div>
  <p class="hidden text-sm print:block">{{ t('rp.generated') }}: {{ new Date().toLocaleString() }} · {{ t('mv.days' + days) }}</p>

  <ErrorState v-if="report.status.value === 'error'" @retry="report.load()" />
  <div v-else class="space-y-6">
    <div class="grid grid-cols-1 gap-4 min-[480px]:grid-cols-2 xl:grid-cols-4">
      <StatCard tone="success" ic="download" :label="t('rp.qtyIn')" :value="A?.received" :unit="t('rp.units')" :loading="loading" />
      <StatCard tone="danger" ic="upload" :label="t('rp.qtyOut')" :value="A?.issued" :unit="t('rp.units')" :loading="loading" />
      <StatCard tone="primary" ic="trend" :label="t('mv.statTotal')" :value="d?.mv.total" :unit="t('unit.items')" :change="d?.mv.total_change_pct ?? undefined" :loading="loading" />
      <StatCard tone="warning" :label="t('rp.attention')" :value="attention" :unit="t('unit.items')" to="/books" :loading="loading" />
    </div>
    <div v-if="loading" class="card skeleton h-64"></div>
    <template v-else>
      <div class="grid gap-6 lg:grid-cols-3">
        <section class="card p-5 lg:col-span-2">
          <h2 class="mb-4 text-base font-bold">{{ t('rp.dailyTitle') }}</h2>
          <p v-if="!hasDaily" class="py-8 text-center text-sm text-ink/60">{{ t('rp.noData') }}</p>
          <template v-else>
            <div class="mb-3 flex flex-wrap gap-4 text-xs text-ink/80">
              <span class="flex items-center gap-1.5"><span class="h-2.5 w-2.5 rounded-full bg-success"></span>{{ t('mv.statIn') }}</span>
              <span class="flex items-center gap-1.5"><span class="h-2.5 w-2.5 rounded-full bg-danger"></span>{{ t('mv.statOut') }}</span>
              <span class="ml-auto">{{ t('rp.peak') }}: {{ num(maxDaily) }}</span>
            </div>
            <div class="flex h-48 items-end gap-px border-b border-line" role="img" :aria-label="t('rp.dailyTitle')">
              <div v-for="x in A.daily" :key="x.date" class="flex h-full min-w-0 flex-1 items-end justify-center gap-px" :title="`${fmtDay(x.date)} · ${t('mv.statIn')} ${x.in} · ${t('mv.statOut')} ${x.out}`">
                <span class="w-full max-w-3 rounded-t bg-success" :style="{ height: (x.in / maxDaily) * 100 + '%' }"></span>
                <span class="w-full max-w-3 rounded-t bg-danger" :style="{ height: (x.out / maxDaily) * 100 + '%' }"></span>
              </div>
            </div>
            <div class="mt-1 flex justify-between text-xs text-ink/60"><span>{{ fmtDay(A.daily[0].date) }}</span><span>{{ fmtDay(A.daily[Math.floor(A.daily.length / 2)].date) }}</span><span>{{ fmtDay(A.daily[A.daily.length - 1].date) }}</span></div>
          </template>
        </section>
        <section class="card p-5">
          <h2 class="mb-4 text-base font-bold">{{ t('rp.stockTitle') }}</h2>
          <div class="space-y-6">
            <div v-for="[label, s] in [[t('sum.books'), d.all.books], [t('sum.cards'), d.all.cards]]" :key="label">
              <div class="mb-1.5 flex justify-between text-sm"><span class="font-semibold">{{ label }}</span><span class="text-ink/70">{{ num(s?.total) }} {{ t('unit.items') }}</span></div>
              <div v-if="s?.total" class="flex h-4 overflow-hidden rounded-full bg-secondary" role="img" :aria-label="label">
                <template v-for="[k, c, l] in seg" :key="k"><span v-if="s[k]" :class="c" :style="{ width: (s[k] / s.total) * 100 + '%' }" :title="`${t(l)}: ${s[k]}`"></span></template>
              </div>
              <div v-else class="h-4 rounded-full bg-secondary"></div>
              <ul class="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-xs text-ink/80"><li v-for="[k, c, l] in seg" :key="k" class="flex items-center gap-1.5"><span class="h-2.5 w-2.5 rounded-full" :class="c"></span>{{ t(l) }} {{ num(s?.[k]) }}</li></ul>
            </div>
          </div>
        </section>
      </div>
      <div class="grid gap-6 lg:grid-cols-3">
        <section v-for="[title, rows] in [[t('rp.topIssued'), A.top], [t('rp.byCategory'), A.cats]]" :key="title" class="card p-5">
          <h2 class="mb-4 text-base font-bold">{{ title }}</h2>
          <p v-if="!rows.length" class="py-8 text-center text-sm text-ink/60">{{ t('rp.noData') }}</p>
          <ol v-else class="space-y-3">
            <li v-for="([name, v], i) in rows" :key="name">
              <div class="mb-1 flex justify-between gap-3 text-sm"><span class="truncate font-medium"><span class="mr-2 text-ink/60">{{ i + 1 }}.</span>{{ name }}</span><span class="shrink-0 font-semibold">{{ num(v) }}</span></div>
              <div class="h-2 overflow-hidden rounded-full bg-secondary"><div class="h-full rounded-full bg-primary" :style="{ width: (v / rows[0][1]) * 100 + '%' }"></div></div>
            </li>
          </ol>
        </section>
        <section class="card p-5">
          <h2 class="mb-4 text-base font-bold">{{ t('rp.others') }}</h2>
          <div v-for="[label, v, tot] in [[t('loc.statActive'), d.loc.active, d.loc.total], [t('loc.statEmpty'), d.loc.empty, d.loc.total], [t('sets.statIn'), d.sets.in_stock, d.sets.total], [t('sets.statLow'), d.sets.low_stock, d.sets.total], [t('sets.statOut'), d.sets.out_of_stock, d.sets.total]]" :key="label"
            class="flex items-center justify-between border-b border-line py-2 text-sm last:border-0">
            <span class="text-ink/80">{{ label }}</span><span class="font-semibold">{{ num(v) }}<span class="font-normal text-ink/60"> / {{ num(tot) }}</span></span>
          </div>
        </section>
      </div>
    </template>
  </div>
</template>
