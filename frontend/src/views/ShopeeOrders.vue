<script setup>
import { computed, reactive, ref } from 'vue'
import { api } from '@/api'
import { t } from '@/i18n'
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

const f = reactive({ direction: 'all', status: 'all', search: '' })
const page = ref(1)
const open = ref(null) // order_sn whose items are expanded

const summary = useLoader((signal) => api.shopeeSummary(signal))
const orders = useLoader((signal) => api.shopeeOrders({
  page: page.value, limit: LIMIT,
  ...(f.direction !== 'all' && { direction: f.direction }),
  ...(f.status !== 'all' && { status: f.status }),
  ...(f.search.trim() && { search: f.search.trim() }),
}, signal))
summary.load()
orders.load()

function refilter() { page.value = 1; orders.load() }
function go(p) { page.value = p; orders.load() }
function reset() { Object.assign(f, { direction: 'all', status: 'all', search: '' }); refilter() }

const groups = computed(() => summary.data.value?.groups ?? [])
const count = (fn) => groups.value.filter(fn).reduce((s, g) => s + g.n, 0)
const stats = computed(() => ({
  toShip: count((g) => g.direction === 'sale' && ['confirmed', 'to_ship'].includes(g.status)),
  sales: groups.value.filter((g) => g.direction === 'sale' && g.status !== 'cancelled').reduce((s, g) => s + g.total, 0),
  sold: count((g) => g.direction === 'sale' && g.status !== 'cancelled'),
  cancelled: count((g) => g.status === 'cancelled'),
  purchases: count((g) => g.direction === 'purchase'),
}))
const statsLoading = computed(() => summary.status.value === 'loading')
const items = computed(() => orders.data.value?.items ?? [])
const pages = computed(() => Math.max(1, Math.ceil((orders.data.value?.total ?? 0) / LIMIT)))
const filtered = computed(() => f.direction !== 'all' || f.status !== 'all' || !!f.search.trim())
const units = (o) => o.items.reduce((s, it) => s + (it.quantity ?? 0), 0)
const sel = 'h-10 rounded-xl border border-line bg-surface px-3 pr-2 text-sm font-semibold focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary/30'
</script>

<template>
  <div class="flex flex-wrap items-start gap-3">
    <div class="min-w-0">
      <h1 class="flex items-center gap-2 text-2xl font-bold"><Icon name="box" :size="26" />{{ t('nav.shopee') }}</h1>
      <p class="mt-1 text-sm text-ink/70">{{ t('sp.subtitle') }}</p>
    </div>
    <p v-if="summary.data.value?.last_sync_at" class="ml-auto flex items-center gap-1.5 text-xs text-ink/60"><Icon name="refresh" :size="14" />{{ t('sp.lastSync') }} {{ fmtDateTime(summary.data.value.last_sync_at) }}</p>
  </div>

  <div class="grid grid-cols-1 gap-4 min-[480px]:grid-cols-2 xl:grid-cols-4">
    <StatCard tone="warning" ic="box" :label="t('sp.statToShip')" :value="stats.toShip" :unit="t('sp.orders')" :loading="statsLoading" />
    <StatCard tone="success" ic="money" :label="t('sp.statSales')" :value="Math.round(stats.sales)" :unit="t('is.baht')" :sub="t('sp.statSalesSub', { n: num(stats.sold) })" :loading="statsLoading" />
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
    <div class="card overflow-x-auto">
      <table class="w-full min-w-[56rem] text-sm">
        <thead class="border-b border-line bg-secondary/40 text-left text-xs text-ink/70">
          <tr>
            <th scope="col" class="px-4 py-2.5">{{ t('sp.colDate') }}</th>
            <th scope="col" class="px-4 py-2.5">{{ t('sp.colOrder') }}</th>
            <th scope="col" class="px-4 py-2.5">{{ t('sp.colStatus') }}</th>
            <th scope="col" class="px-4 py-2.5">{{ t('sp.colItems') }}</th>
            <th scope="col" class="px-4 py-2.5">{{ t('sp.colParty') }}</th>
            <th scope="col" class="px-4 py-2.5 text-right">{{ t('sp.colTotal') }}</th>
          </tr>
        </thead>
        <tbody>
          <template v-for="o in items" :key="o.order_sn">
            <tr class="border-b border-line align-top last:border-0 hover:bg-secondary/20">
              <td class="whitespace-nowrap px-4 py-3 text-ink/80">{{ o.ordered_at ? fmtDateTime(o.ordered_at) : '–' }}</td>
              <td class="px-4 py-3">
                <p class="font-mono text-xs font-semibold">{{ o.order_sn }}</p>
                <p class="mt-0.5 flex flex-wrap gap-1 text-xs">
                  <span class="rounded px-1.5 py-0.5 font-medium" :class="o.direction === 'sale' ? 'bg-primary/10 text-primary' : 'bg-violet-500/10 text-violet-600'">{{ t(o.direction === 'sale' ? 'sp.sale' : 'sp.purchase') }}</span>
                  <span v-if="o.cod" class="rounded bg-warning/10 px-1.5 py-0.5 font-medium text-warning">{{ t('sp.cod') }}</span>
                </p>
              </td>
              <td class="px-4 py-3"><span class="inline-block whitespace-nowrap rounded-full px-2 py-1 text-xs font-semibold leading-none text-white" :class="STATUS[o.status]?.cls">{{ t(STATUS[o.status]?.key ?? 'sp.st.other') }}</span></td>
              <td class="max-w-[26rem] px-4 py-3">
                <p class="truncate font-medium" :title="o.items[0]?.name">{{ o.items[0]?.name ?? '–' }}</p>
                <p class="text-xs text-ink/60">
                  <template v-if="o.items[0]?.option">{{ o.items[0].option }} · </template>{{ t('sp.units', { n: num(units(o)) }) }}
                  <button v-if="o.items.length > 1" type="button" class="ml-1 font-semibold text-primary hover:underline" :aria-expanded="open === o.order_sn" @click="open = open === o.order_sn ? null : o.order_sn">{{ open === o.order_sn ? t('sp.hide') : t('sp.more', { n: o.items.length - 1 }) }}</button>
                </p>
              </td>
              <td class="px-4 py-3 text-ink/80">{{ o.counterparty ?? '–' }}</td>
              <td class="whitespace-nowrap px-4 py-3 text-right font-semibold tabular-nums">{{ o.total == null ? '–' : baht(o.total) }}</td>
            </tr>
            <tr v-if="open === o.order_sn" class="border-b border-line bg-bg/50">
              <td colspan="6" class="px-4 py-2">
                <ol class="space-y-1 text-xs">
                  <li v-for="(it, i) in o.items" :key="i" class="flex gap-3">
                    <span class="w-5 shrink-0 text-ink/50">{{ i + 1 }}.</span>
                    <span class="min-w-0 flex-1">{{ it.name }}<span v-if="it.option" class="text-ink/60"> · {{ it.option }}</span></span>
                    <span class="shrink-0 tabular-nums">× {{ it.quantity }}</span>
                    <span class="w-20 shrink-0 text-right tabular-nums">{{ baht(it.price) }}</span>
                  </li>
                </ol>
              </td>
            </tr>
          </template>
        </tbody>
      </table>
    </div>
    <div class="flex flex-wrap items-center gap-3">
      <p class="text-sm text-ink/70">{{ t('mv.showing', { a: (page - 1) * LIMIT + 1, b: (page - 1) * LIMIT + items.length, n: orders.data.value.total }) }}</p>
      <Pager inline :page="page" :pages="pages" @go="go" />
    </div>
  </template>
</template>
