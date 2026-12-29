<script setup>
import { computed, ref } from 'vue'
import { RouterLink } from 'vue-router'
import { api } from '@/api'
import { getLang, t } from '@/i18n'
import { num } from '@/utils/format.js'
import { useLoader } from '@/composables/useLoader.js'
import ErrorState from '@/components/ErrorState.vue'
import Icon from '@/components/Icon.vue'
import StatCard from '@/components/StatCard.vue'
import StateBox from '@/components/StateBox.vue'
import StatusTabs from '@/components/StatusTabs.vue'

// The Shopee part of the shop's sales book against the orders read from the Shopee emails.
const year = ref('all')
const cmp = useLoader((signal) => api.salesCompare(year.value === 'all' ? {} : { year: year.value }, signal))
cmp.load()
const d = computed(() => (cmp.data.value?.empty ? null : cmp.data.value))
const b = computed(() => d.value?.bridge)
const loading = computed(() => cmp.status.value === 'loading')
const baht = (v) => '฿' + num(Math.round(v ?? 0))
const pct = (v, all) => (all ? Math.round((v / all) * 1000) / 10 : 0)
const signed = (v) => (v < 0 ? '−' : '+') + baht(Math.abs(v))
const monthName = (k) => { const [y, m] = k.split('-').map(Number); return new Intl.DateTimeFormat(getLang(), { month: 'long', year: 'numeric' }).format(new Date(y, m - 1, 1)) }

// from the emails' total to the sheet's, one reason per line
const steps = computed(() => !b.value ? [] : [
  ...['mail_only', 'newer', 'sheet_excluded', 'no_price'].map((k) => ({ k, n: b.value[k].n, v: -b.value[k].baht })),
  { k: 'fees', n: b.value.matched.n, v: -b.value.fees },
  ...['sheet_only', 'before_mail', 'mail_cancelled'].map((k) => ({ k, n: b.value[k].n, v: b.value[k].baht })),
].filter((s) => s.n))

const LISTS = [['mail_only', 'sr.b.mail_only', 'warning'], ['sheet_only', 'sr.b.sheet_only', 'primary'], ['odd', 'sr.odd', 'danger'], ['mail_cancelled', 'sr.b.mail_cancelled', 'danger'], ['sheet_excluded', 'sr.b.sheet_excluded', 'danger'], ['no_price', 'sr.noPrice', 'warning'], ['guessed', 'sr.guessed', 'muted']]
const tab = ref('mail_only')
const all = ref(false)
const counts = computed(() => Object.fromEntries(LISTS.map(([k]) => [k, d.value?.lists[k].length ?? 0])))
const rows = computed(() => d.value?.lists[tab.value] ?? [])
const shown = computed(() => (all.value ? rows.value : rows.value.slice(0, 30)))
const pick = (k) => { tab.value = k; all.value = false }
</script>

<template>
  <div class="flex flex-wrap items-start gap-3">
    <div class="min-w-0">
      <h1 class="flex items-center gap-2 text-2xl font-bold"><Icon name="copy" :size="26" />{{ t('sr.compare') }}</h1>
      <p class="mt-1 max-w-3xl text-sm text-ink/70">{{ t('sr.cmpSub') }}</p>
      <p v-if="d" class="text-sm text-ink/70">{{ t('sr.range', { a: d.first_mail, b: d.last_sheet }) }}</p>
    </div>
    <div class="ml-auto flex items-center gap-2">
      <select v-model="year" :aria-label="t('sp.year')" class="h-10 rounded-xl border border-line bg-surface px-3 pr-2 text-sm font-semibold" @change="all = false; cmp.load()">
        <option value="all">{{ t('rpt.allTime') }}</option>
        <option v-for="y in d?.years ?? []" :key="y" :value="String(y)">{{ y }}</option>
      </select>
      <RouterLink to="/sales" class="btn"><Icon name="chevronLeft" :size="16" />{{ t('sr.title') }}</RouterLink>
    </div>
  </div>

  <ErrorState v-if="cmp.status.value === 'error'" @retry="cmp.load" />
  <StateBox v-else-if="cmp.data.value?.empty" icon="money" :title="t('sr.emptyTitle')" :body="t('sr.emptyBody')" />
  <template v-else>
    <div class="grid grid-cols-2 gap-2.5 lg:grid-cols-4">
      <StatCard compact tone="primary" ic="mail" :label="t('sr.mailSales')" :value="Math.round(b?.mail.baht ?? 0)" :unit="t('is.baht')" :sub="t('sr.mailSub', { n: num(b?.mail.n) })" :loading="loading" />
      <StatCard compact tone="success" ic="clipboard" :label="t('sr.sheetSales')" :value="Math.round(b?.sheet.baht ?? 0)" :unit="t('is.baht')" :sub="t('sr.sheetSub', { n: num(b?.sheet.n) })" :loading="loading" />
      <StatCard compact tone="purple" ic="check" :label="t('sr.paired')" :value="b?.matched.n ?? 0" :unit="t('sp.orders')" :sub="t('sr.pairedSub', { p: pct(b?.matched.n, b?.mail.n) })" :loading="loading" />
      <StatCard compact tone="warning" ic="minus" :label="t('sr.feeStat')" :value="Math.round(b?.fees ?? 0)" :unit="t('is.baht')" :sub="t('sr.feeSub', { p: pct(b?.fees, b?.matched.gross) })" :loading="loading" />
    </div>

    <div v-if="!d" class="card skeleton h-72"></div>
    <template v-else>
      <div class="grid gap-4 lg:grid-cols-2">
        <section class="card fade-in min-w-0 self-start p-5">
          <h2 class="mb-3 text-base font-bold">{{ t('sr.bridge') }}</h2>
          <dl class="text-sm">
            <div class="flex justify-between gap-3 py-2 font-bold"><dt>{{ t('sr.b.mail') }}</dt><dd class="tabular-nums">{{ baht(b.mail.baht) }}</dd></div>
            <div v-for="s in steps" :key="s.k" class="flex justify-between gap-3 border-t border-line py-2"><dt>{{ t('sr.b.' + s.k) }} <span class="whitespace-nowrap text-ink/60">({{ num(s.n) }} {{ t('sp.orders') }})</span></dt><dd class="shrink-0 tabular-nums">{{ signed(s.v) }}</dd></div>
            <div class="flex justify-between gap-3 border-t-2 border-line py-2 font-bold"><dt>{{ t('sr.b.sheet') }}</dt><dd class="tabular-nums">{{ baht(b.sheet.baht) }}</dd></div>
          </dl>
        </section>
        <section class="card fade-in min-w-0 p-5">
          <h2 class="mb-3 text-base font-bold">{{ t('sr.monthly') }}</h2>
          <div class="max-h-96 overflow-auto rounded-lg border border-line">
            <table class="w-full text-sm">
              <thead class="sticky top-0 bg-surface text-right text-xs text-ink/70"><tr><th scope="col" class="px-3 py-2 text-left">{{ t('rpt.month') }}</th><th scope="col" class="px-3 py-2">{{ t('sr.mailCol') }}</th><th scope="col" class="px-3 py-2">{{ t('sr.sheetCol') }}</th><th scope="col" class="px-3 py-2">{{ t('sr.diff') }}</th></tr></thead>
              <tbody><tr v-for="m in [...d.months].reverse()" :key="m.month" class="border-t border-line text-right align-top tabular-nums">
                <td class="px-3 py-1.5 text-left">{{ monthName(m.month) }}</td>
                <td class="px-3 py-1.5">{{ baht(m.mail_baht) }}<span class="block text-xs text-ink/60">{{ num(m.mail_orders) }} {{ t('sp.orders') }}</span></td>
                <td class="px-3 py-1.5">{{ baht(m.sheet_baht) }}<span class="block text-xs text-ink/60">{{ num(m.sheet_orders) }} {{ t('sp.orders') }}</span></td>
                <td class="px-3 py-1.5 font-semibold">{{ signed(m.sheet_baht - m.mail_baht) }}<span v-if="m.mail_baht" class="block text-xs font-normal text-ink/60">{{ pct(m.sheet_baht - m.mail_baht, m.mail_baht) }}%</span></td>
              </tr></tbody>
            </table>
          </div>
        </section>
      </div>

      <h2 class="text-base font-bold">{{ t('sr.details') }}</h2>
      <StatusTabs :model-value="tab" :defs="LISTS" :counts="counts" @update:model-value="pick" />
      <p class="text-sm text-ink/70">{{ t('sr.h.' + tab) }}</p>
      <StateBox v-if="!rows.length" icon="check" :title="t('sr.none')" />
      <div v-else class="card fade-in overflow-x-auto p-2">
        <table class="w-full min-w-180 table-fixed text-sm">
          <thead class="text-left text-xs text-ink/70"><tr><th scope="col" class="w-28 px-3 py-2">{{ t('sr.date') }}</th><th scope="col" class="px-3 py-2">{{ t('sr.inSheet') }}</th><th scope="col" class="px-3 py-2">{{ t('sr.inMail') }}</th></tr></thead>
          <tbody><tr v-for="(r, i) in shown" :key="tab + i" class="border-t border-line align-top">
            <td class="px-3 py-2 tabular-nums">{{ r.date }}</td>
            <td class="px-3 py-2">
              <span v-if="!r.entries.length" class="text-ink/60">{{ t('sr.notInSheet') }}</span>
              <div v-for="e in r.entries" :key="e.rows[0]" class="mb-1.5">
                <strong class="tabular-nums">{{ e.amount == null ? t('sr.noPrice') : baht(e.amount) }}</strong> <span class="text-xs text-ink/60">{{ t('sr.row', { s: 'Shopee', n: e.rows.length > 1 ? e.rows[0] + '–' + e.rows.at(-1) : e.rows[0] }) }}<template v-if="e.date !== r.date"> · {{ e.date }}</template></span>
                <span v-for="(x, j) in e.titles" :key="j" class="block break-words">{{ x }}</span>
                <span v-if="e.note" class="block break-words text-xs text-ink/60">{{ e.note }}</span>
              </div>
            </td>
            <td class="px-3 py-2">
              <span v-if="!r.order" class="text-ink/60">{{ t('sr.noMail') }}</span>
              <template v-else>
                <strong class="tabular-nums">{{ baht(r.order.gross) }}</strong> <span class="text-xs text-ink/60">#{{ r.order.order_sn }} · {{ t('sp.st.' + r.order.status) }}</span>
                <span v-for="(it, j) in r.order.items" :key="j" class="block break-words">{{ it.name }}<span v-if="it.option" class="text-ink/60"> · {{ it.option }}</span> × {{ it.quantity }}</span>
              </template>
            </td>
          </tr></tbody>
        </table>
        <button v-if="shown.length < rows.length" type="button" class="btn m-2" @click="all = true">{{ t('sr.more', { n: rows.length }) }}</button>
      </div>
    </template>
  </template>
</template>
