<script setup>
import { movementName } from '@/utils/lang.js'
import { ISSUE_CHANNELS } from '@/utils/issueChannel.js'
import { computed, reactive, ref, watch } from 'vue'
import { api } from '@/api'
import { t } from '@/i18n'
import { search } from '@/stores/search.js'
import { fmtDateTime } from '@/utils/format.js'
import { useLoader } from '@/composables/useLoader.js'
import EmptyState from '@/components/EmptyState.vue'
import DetailRow from '@/components/DetailRow.vue'
import ErrorState from '@/components/ErrorState.vue'
import Icon from '@/components/Icon.vue'
import Modal from '@/components/Modal.vue'
import Pager from '@/components/Pager.vue'
import StatCard from '@/components/StatCard.vue'

const ACTIVITY = {
  receive: { key: 'mv.receive', cls: 'bg-success', ic: 'download' },
  issue: { key: 'mv.issue', cls: 'bg-danger', ic: 'upload' },
  set: { key: 'mv.set', cls: 'bg-warning', ic: 'box' },
  shelve: { key: 'mv.shelve', cls: 'bg-warning', ic: 'shelf' },
}
const PERIODS = [7, 30, 90]
const LIMIT = 20
const isOutgoing = (m) => m.activity === 'issue' || m.quantity < 0

const days = ref(30)
const page = ref(1)
const f = reactive({ item_type: 'all', category: 'all', activity: 'all', issue_channel: 'all', history: 'all', from: '', to: '' })
const dates = reactive({ from: '', to: '' }) // typed dates, applied with the search button
const categories = ref([])
const detail = ref(null)

const moves = useLoader((signal) => api.listMovements({ search: search.value, days: days.value, ...f, page: page.value, limit: LIMIT }, signal))
const stats = useLoader((signal) => Promise.all([api.movementsSummary({ days: days.value }, signal), api.summary(signal)]))
moves.load()
stats.load()
watch(moves.data, (d) => { if (d?.categories) categories.value = d.categories })
watch(search, () => { page.value = 1; moves.load(250) })

const items = computed(() => moves.data.value?.items ?? [])
const total = computed(() => moves.data.value?.total ?? 0)
const pages = computed(() => Math.max(1, Math.ceil(total.value / LIMIT)))
const from = computed(() => (page.value - 1) * LIMIT + 1)
const to = computed(() => Math.min(page.value * LIMIT, total.value))
const loadingStats = computed(() => stats.status.value === 'loading')
const mv = computed(() => stats.data.value?.[0])
const all = computed(() => stats.data.value?.[1])
const allTotal = computed(() => (all.value ? (all.value.books?.total ?? 0) + (all.value.cards?.total ?? 0) : null))
const allSplit = computed(() => (all.value ? `${t('sum.books')} ${(all.value.books?.total ?? 0).toLocaleString()} · ${t('sum.cards')} ${(all.value.cards?.total ?? 0).toLocaleString()}` : ''))

function refilter() { page.value = 1; moves.load() }
function changeActivity() {
  if (f.activity !== 'issue') f.issue_channel = 'all'
  refilter()
}
function changePeriod() { f.from = f.to = dates.from = dates.to = ''; page.value = 1; stats.load(); moves.load() }
function apply() { f.from = dates.from; f.to = dates.to; refilter() }
function resetAll() {
  Object.assign(f, { item_type: 'all', category: 'all', activity: 'all', issue_channel: 'all', history: 'all', from: '', to: '' })
  dates.from = dates.to = ''
  search.value = ''
  refilter()
}
function goto(p) { page.value = p; moves.load() }

const sel = 'h-10 rounded-xl border border-line bg-surface px-3 pr-2 text-sm font-semibold focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary/30'
const dateCls = 'h-10 rounded-xl border border-line bg-surface px-3 text-sm focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary/30'
</script>

<template>
  <div class="mb-4 flex flex-wrap items-start gap-3">
    <div class="min-w-0">
      <h1 class="flex items-center gap-2 text-2xl font-bold"><Icon name="history" :size="28" />{{ t('nav.movements') }}</h1>
      <p class="mt-1 text-sm text-ink/70">{{ t('mv.subtitle') }}</p>
    </div>
    <label class="ml-auto flex items-center gap-2 rounded-xl border border-line bg-surface px-3 text-sm font-medium"><Icon name="calendar" :size="18" />{{ t('mv.period') }}:
      <select v-model.number="days" class="h-10 bg-transparent pr-1 font-semibold focus:outline-none" @change="changePeriod"><option v-for="d in PERIODS" :key="d" :value="d">{{ t('mv.days' + d) }}</option></select>
    </label>
  </div>
  <div class="mb-4 grid grid-cols-1 gap-4 min-[480px]:grid-cols-2 xl:grid-cols-4">
    <StatCard tone="success" ic="download" :label="t('mv.statIn')" :value="mv?.received" :unit="t('unit.items')" :change="mv?.received_change_pct ?? undefined" :loading="loadingStats" />
    <StatCard tone="danger" ic="upload" :label="t('mv.statOut')" :value="mv?.issued" :unit="t('unit.items')" :change="mv?.issued_change_pct ?? undefined" :loading="loadingStats" />
    <StatCard tone="primary" :label="t('stat.total')" :value="allTotal" :unit="t('unit.items')" :sub="allSplit" :loading="loadingStats" />
    <StatCard tone="purple" ic="trend" :label="t('mv.statTotal')" :value="mv?.total" :unit="t('unit.items')" :change="mv?.total_change_pct ?? undefined" :loading="loadingStats" />
  </div>
  <div class="mb-4 flex flex-wrap items-center gap-3">
    <select v-model="f.item_type" :aria-label="t('mv.allTypes')" :class="sel" @change="refilter">
      <option value="all">{{ t('mv.allTypes') }}</option><option value="books">{{ t('sum.books') }}</option><option value="cards">{{ t('sum.cards') }}</option>
    </select>
    <select v-model="f.category" :aria-label="t('mv.allCategories')" :class="sel" @change="refilter">
      <option value="all">{{ t('mv.allCategories') }}</option><option v-for="c in categories" :key="c" :value="c">{{ c }}</option>
    </select>
    <select v-model="f.activity" :aria-label="t('mv.allActivities')" :class="sel" @change="changeActivity">
      <option value="all">{{ t('mv.allActivities') }}</option><option v-for="(v, k) in ACTIVITY" :key="k" :value="k">{{ t(v.key) }}</option>
    </select>
    <select v-if="f.activity === 'issue'" v-model="f.issue_channel" :aria-label="t('is.channel')" :class="sel" @change="refilter">
      <option value="all">{{ t('mv.allChannels') }}</option>
      <option v-for="(label, value) in ISSUE_CHANNELS" :key="value" :value="value">{{ label }}</option>
      <option value="none">{{ t('is.channelNone') }}</option>
    </select>
    <select v-model="f.history" :aria-label="t('mv.historyAll')" :class="sel" @change="refilter">
      <option value="all">{{ t('mv.historyAll') }}</option><option value="hide">{{ t('mv.historyHide') }}</option><option value="only">{{ t('mv.historyOnly') }}</option>
    </select>
    <div class="ml-auto flex flex-wrap items-center gap-2">
      <input v-model="dates.from" type="date" :aria-label="t('mv.dateFrom')" :title="t('mv.dateFrom')" :class="dateCls">
      <span class="text-ink/60">–</span>
      <input v-model="dates.to" type="date" :aria-label="t('mv.dateTo')" :title="t('mv.dateTo')" :class="dateCls">
      <button type="button" class="btn btn-primary" @click="apply"><Icon name="search" :size="16" />{{ t('mv.search') }}</button>
      <button type="button" class="btn" @click="resetAll"><Icon name="history" :size="16" />{{ t('mv.reset') }}</button>
    </div>
  </div>

  <div v-if="moves.status.value === 'loading'" role="status" :aria-label="t('state.loading')" class="card space-y-3 p-4"><div v-for="n in LIMIT" :key="n" class="skeleton h-9"></div></div>
  <ErrorState v-else-if="moves.status.value === 'error'" @retry="moves.load()" />
  <EmptyState v-else-if="!items.length" searching @clear="resetAll" />
  <template v-else>
    <div class="card overflow-hidden">
      <div class="overflow-x-auto">
        <table class="w-full min-w-[860px] text-sm">
          <thead class="border-b border-line bg-secondary/40">
            <tr>
              <th v-for="k in ['mv.colDate', 'mv.colType', 'mv.colItem', 'mv.colQty']" :key="k" scope="col" class="px-4 py-2.5 text-left text-xs font-semibold text-ink/80">{{ t(k) }}</th>
              <th v-if="f.activity === 'issue'" scope="col" class="whitespace-nowrap px-4 py-2.5 text-left text-xs font-semibold text-ink/80">{{ t('is.channel') }}</th>
              <th v-for="k in ['mv.colNote', 'mv.colBy']" :key="k" scope="col" class="px-4 py-2.5 text-left text-xs font-semibold text-ink/80">{{ t(k) }}</th>
              <th class="relative w-px px-4"><span class="sr-only">{{ t('action.detail') }}</span></th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="m in items" :key="m.id" class="border-b border-line last:border-0 hover:bg-secondary/30">
              <td class="whitespace-nowrap px-4 py-3">{{ fmtDateTime(m.at) }}</td>
              <td class="px-4 py-3"><span class="inline-flex items-center gap-1.5 whitespace-nowrap rounded-full px-2.5 py-1 text-xs font-semibold text-white" :class="ACTIVITY[m.activity].cls"><Icon :name="ACTIVITY[m.activity].ic" :size="13" />{{ t(ACTIVITY[m.activity].key) }}</span></td>
              <td class="px-4 py-3 font-medium">{{ movementName(m) }}</td>
              <td class="px-4 py-3"><span v-if="m.quantity == null" class="text-ink/60">–</span><span v-else class="font-semibold" :class="!isOutgoing(m) ? 'text-success' : 'text-danger'">{{ !isOutgoing(m) ? '+' : '−' }}{{ Math.abs(m.quantity) }}</span></td>
              <td v-if="f.activity === 'issue'" class="whitespace-nowrap px-4 py-3 text-ink/80">{{ ISSUE_CHANNELS[m.issue_channel] ?? t('is.channelNone') }}</td>
              <td class="px-4 py-3 text-ink/80">{{ m.note }}<span v-if="m.history_only" class="ml-1.5 inline-block whitespace-nowrap rounded-full bg-secondary px-2 py-0.5 text-xs font-semibold text-ink/70">{{ t('mv.historyBadge') }}</span></td>
              <td class="whitespace-nowrap px-4 py-3"><span class="inline-flex items-center gap-2" :title="m.operator_name"><span aria-hidden="true" class="flex h-6 w-6 items-center justify-center rounded-full bg-secondary text-xs font-bold text-primary">{{ m.operator[0] ?? '?' }}</span>{{ m.operator }}</span></td>
              <td class="px-4 py-2"><button type="button" class="btn !min-h-9 whitespace-nowrap !px-3 !text-[13px]" @click="detail = m">{{ t('action.detail') }}<Icon name="chevronRight" :size="14" /></button></td>
            </tr>
          </tbody>
        </table>
      </div>
    </div>
    <div class="mt-4 flex flex-wrap items-center gap-3">
      <p class="text-sm text-ink/70">{{ t('mv.showing', { a: from, b: to, n: total }) }}</p>
      <Pager inline :page="page" :pages="pages" @go="goto" />
    </div>
  </template>

  <Modal v-if="detail" @close="detail = null">
    <div class="p-5">
      <h2 id="dlg-title" class="text-lg font-bold">{{ movementName(detail) }}</h2>
      <dl class="mt-3">
        <DetailRow :label="t('mv.colDate')">{{ fmtDateTime(detail.at) }}</DetailRow>
        <DetailRow :label="t('mv.colType')"><span class="inline-flex items-center gap-1.5 whitespace-nowrap rounded-full px-2.5 py-1 text-xs font-semibold text-white" :class="ACTIVITY[detail.activity].cls"><Icon :name="ACTIVITY[detail.activity].ic" :size="13" />{{ t(ACTIVITY[detail.activity].key) }}</span></DetailRow>
        <DetailRow :label="t('mv.colQty')"><span v-if="detail.quantity == null" class="text-ink/60">–</span><span v-else :class="!isOutgoing(detail) ? 'text-success' : 'text-danger'">{{ !isOutgoing(detail) ? '+' : '−' }}{{ Math.abs(detail.quantity) }}</span></DetailRow>
        <DetailRow :label="t('mv.colNote')">{{ detail.note }}<span v-if="detail.history_only" class="block text-ink/60">{{ t('mv.historyNote') }}</span></DetailRow>
        <DetailRow v-if="detail.activity === 'issue'" :label="t('is.channel')">{{ ISSUE_CHANNELS[detail.issue_channel] ?? t('is.channelNone') }}</DetailRow>
        <DetailRow :label="t('mv.colBy')">{{ detail.operator }}<span v-if="detail.operator_name && detail.operator_name !== detail.operator" class="text-ink/60"> · {{ detail.operator_name }}</span></DetailRow>
      </dl>
      <div class="mt-5 flex justify-end"><button type="button" class="btn btn-primary" data-autofocus @click="detail = null">{{ t('action.close') }}</button></div>
    </div>
  </Modal>
</template>
