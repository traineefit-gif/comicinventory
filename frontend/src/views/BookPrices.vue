<script setup>
import { computed, nextTick, onBeforeUnmount, onMounted, reactive, ref, watch } from 'vue'
import { onBeforeRouteLeave } from 'vue-router'
import { api } from '@/api'
import { t } from '@/i18n'
import { baht, fmtDateTime, num } from '@/utils/format.js'
import { localized } from '@/utils/lang.js'
import { validPrice } from '@/utils/validation.js'
import { user } from '@/stores/session.js'
import { useLoader } from '@/composables/useLoader.js'
import ConfirmDialog from '@/components/ConfirmDialog.vue'
import Cover from '@/components/Cover.vue'
import ErrorState from '@/components/ErrorState.vue'
import Icon from '@/components/Icon.vue'
import PageBanner from '@/components/PageBanner.vue'
import PriceImportDialog from '@/components/PriceImportDialog.vue'
import Pager from '@/components/Pager.vue'
import StateBox from '@/components/StateBox.vue'

// Selling prices for many books at once, grouped by series. Typed prices are kept across pages and filters
// until saved; "price the whole series" sets every volume of a series that has no price yet.
const LIMIT = 50
const MAX_PRICE = 9999999
const f = reactive({ missing: true, search: '' })
const page = ref(1)
const list = useLoader((signal) => api.bookPricing({
  page: page.value, limit: LIMIT, missing: f.missing ? '1' : '0', ...(f.search.trim() && { search: f.search.trim() }),
}, signal))
list.load()

let searchTimer
function refilter() { page.value = 1; list.load() }
function onSearch() { clearTimeout(searchTimer); searchTimer = setTimeout(refilter, 300) }
function go(p) { page.value = p; list.load(); window.scrollTo({ top: 0 }) }
const items = computed(() => list.data.value?.items ?? [])
const counts = computed(() => list.data.value?.counts ?? { missing: 0, all: 0 })
const total = computed(() => list.data.value?.total ?? 0)
const pages = computed(() => Math.max(1, Math.ceil(total.value / LIMIT)))

const seriesName = (b) => localized({ title_th: b.series_th, title_en: b.series_en, title_jp: b.series_jp }, 'title')
const bookName = (b) => localized(b, 'title') || seriesName(b) || b.isbn
// a header row before the first book of each series on the page
const rows = computed(() => {
  const out = []
  let last
  for (const b of items.value) {
    const key = b.series_id ?? 'none:' + b.id
    if (key !== last && b.series_id != null) out.push({ head: true, key: 's' + b.series_id, b })
    last = key
    out.push({ head: false, key: 'b' + b.id, b })
  }
  return out
})

// ---- typed prices and costs (id -> text), saved together ----
const edits = reactive({})
const costEdits = reactive({})
const typed = (v) => String(v ?? '').trim() !== ''
const dirty = computed(() => [...new Set([...Object.keys(edits).filter((id) => typed(edits[id])), ...Object.keys(costEdits).filter((id) => typed(costEdits[id]))])])
const invalid = (v) => typed(v) && !validPrice(v, MAX_PRICE)
const hasInvalid = computed(() => dirty.value.some((id) => invalid(edits[id]) || invalid(costEdits[id])))
// the price or cost the book will have after saving (typed value first, then the saved one)
const after = (b, map, saved) => (typed(map[b.id]) && !invalid(map[b.id]) ? Number(String(map[b.id]).trim()) : saved)
const belowCost = (b) => {
  const price = after(b, edits, b.price)
  const cost = after(b, costEdits, b.cost)
  return price != null && cost != null && price < cost
}
const saving = ref(false)
const message = reactive({ text: '', tone: 'ok' })
const say = (text, tone = 'ok') => Object.assign(message, { text, tone })

// Enter moves down the same column: price to the next price, cost to the next cost
function nextInput(e) {
  const all = [...document.querySelectorAll(e.target.hasAttribute('data-cost-input') ? '[data-cost-input]' : '[data-price-input]')]
  const i = all.indexOf(e.target)
  ;(all[i + 1] ?? all[i])?.focus()
  all[i + 1]?.select?.()
}
async function saveAll() {
  if (!dirty.value.length || hasInvalid.value) return
  saving.value = true
  say('')
  try {
    const body = dirty.value.map((id) => ({
      id: Number(id),
      ...(typed(edits[id]) && { price: Number(String(edits[id]).trim()) }),
      ...(typed(costEdits[id]) && { cost: Number(String(costEdits[id]).trim()) }),
    }))
    let updated = 0
    for (let i = 0; i < body.length; i += 200) updated += (await api.saveBookPrices(body.slice(i, i + 200))).updated
    for (const id of dirty.value) { delete edits[id]; delete costEdits[id] }
    say(t('pr.saved', { n: num(updated) }))
    list.load()
  } catch {
    say(t('form.saveError'), 'err')
  } finally { saving.value = false }
}
// ---- suggested price from the Japanese cover price (openBD, yen before tax): cover × rate, rounded up ----
const STEPS = [1, 5, 10]
// the formula is the shop's (GET/PUT /books/price-formula): staff see it, an admin can try another and save it for everyone
const isAdmin = computed(() => user.value?.role === 'admin')
const shopFormula = ref({ rate: 0.3, step: 5, updated_by: null, updated_at: null })
const formula = reactive({ rate: '0.3', step: 5 })
const rateOk = computed(() => /^\d{1,2}(\.\d{1,3})?$/.test(formula.rate.trim()) && Number(formula.rate) > 0)
const formulaChanged = computed(() => Number(formula.rate) !== shopFormula.value.rate || formula.step !== shopFormula.value.step)
const formulaSaving = ref(false)
function useShopFormula(f) {
  shopFormula.value = f
  Object.assign(formula, { rate: String(f.rate), step: STEPS.includes(f.step) ? f.step : 5 })
}
api.priceFormula().then(useShopFormula).catch(() => { /* keep the default */ })
async function saveFormula() {
  if (!rateOk.value || !formulaChanged.value) return
  formulaSaving.value = true
  try {
    useShopFormula(await api.savePriceFormula({ rate: Number(formula.rate), step: formula.step }))
    say(t('pr.formulaSaved'))
  } catch {
    say(t('form.saveError'), 'err')
  } finally { formulaSaving.value = false }
}
const yen = reactive({})
let coverCtrl
watch(items, async (list) => {
  coverCtrl?.abort()
  const ids = list.filter((b) => !(b.id in yen)).map((b) => b.id)
  if (!ids.length) return
  coverCtrl = new AbortController()
  try {
    const { prices } = await api.coverPrices(ids, coverCtrl.signal)
    for (const id of ids) yen[id] = prices[id] ?? null
  } catch { /* no suggestions this time */ }
})
const suggest = (b) => {
  const y = yen[b.id]
  if (y == null || !rateOk.value) return null
  return Math.ceil((y * Number(formula.rate)) / formula.step - 1e-9) * formula.step
}
const useSuggestion = (b) => { edits[b.id] = String(suggest(b)) }
// fill every book on this page that has no price and nothing typed yet
function fillPage() {
  let n = 0
  for (const b of items.value) {
    if (b.price != null || String(edits[b.id] ?? '').trim() || suggest(b) == null) continue
    useSuggestion(b)
    n++
  }
  say(n ? t('pr.filled', { n: num(n) }) : t('pr.nothingToFill'), n ? 'ok' : 'err')
}
const canFill = computed(() => items.value.some((b) => b.price == null && suggest(b) != null && !String(edits[b.id] ?? '').trim()))

function discard() {
  for (const k of Object.keys(edits)) delete edits[k]
  for (const k of Object.keys(costEdits)) delete costEdits[k]
  say('')
}

// ---- one price for a whole series ----
const seriesPrice = reactive({})
const toSeries = ref(null)
function askSeries(b) {
  const v = String(seriesPrice[b.series_id] ?? '').trim()
  if (!validPrice(v, MAX_PRICE) || v === '') return say(t('pr.priceInvalid'), 'err')
  toSeries.value = { id: b.series_id, name: seriesName(b), price: Number(v), n: b.series_missing }
}
async function applySeries() {
  const s = toSeries.value
  const r = await api.setSeriesPrice({ series_id: s.id, price: s.price })
  delete seriesPrice[s.id]
  say(t('pr.seriesSaved', { name: s.name, n: num(r.updated), price: baht(s.price) }))
  list.load()
}

// ---- price list import (CSV or cells pasted from Excel) ----
const importing = ref(false)
function imported(n, partial) {
  if (!partial) importing.value = false
  say(t('imp.done', { n: num(n) }))
  list.load()
}

// typed prices that are not saved yet: ask before leaving the page or closing the tab
const onUnload = (e) => { if (dirty.value.length) e.preventDefault() }
onMounted(() => window.addEventListener('beforeunload', onUnload))
onBeforeUnmount(() => window.removeEventListener('beforeunload', onUnload))
onBeforeRouteLeave(() => !dirty.value.length || window.confirm(t('pr.leave', { n: dirty.value.length })))
nextTick(() => document.querySelector('[data-price-search]')?.focus())
</script>

<template>
  <PageBanner icon="money" :title="t('nav.prices')" :subtitle="t('pr.subtitle')" />

  <div class="card flex flex-wrap items-center gap-2 p-3">
    <div class="flex gap-1 rounded-xl bg-secondary/50 p-1" role="tablist">
      <button v-for="[on, label, n] in [[true, 'pr.missing', counts.missing], [false, 'tab.all', counts.all]]" :key="label" type="button" role="tab" :aria-selected="f.missing === on"
        class="min-h-9 rounded-lg px-3.5 text-sm font-semibold" :class="f.missing === on ? 'bg-surface text-primary shadow-sm' : 'text-ink/70 hover:text-ink'"
        @click="f.missing = on; refilter()">{{ t(label) }} <span class="tabular-nums text-ink/60">{{ num(n) }}</span></button>
    </div>
    <button type="button" class="btn min-h-10 sm:ml-auto" @click="importing = true"><Icon name="upload" :size="16" />{{ t('imp.open') }}</button>
    <label class="relative w-full sm:w-80">
      <span class="sr-only">{{ t('pr.search') }}</span>
      <Icon name="search" :size="16" class="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-ink/50" />
      <input v-model="f.search" data-price-search type="search" maxlength="100" :placeholder="t('pr.search')" class="h-10 w-full rounded-xl border border-line bg-surface pl-9 pr-3 text-sm focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary/30" @input="onSearch">
    </label>
  </div>

  <div class="card flex flex-wrap items-center gap-x-2 gap-y-2 p-3 text-sm">
    <template v-if="isAdmin">
      <label for="pr-rate" class="font-medium">{{ t('pr.formula') }}</label>
      <input id="pr-rate" v-model="formula.rate" type="text" inputmode="decimal" maxlength="6" :aria-invalid="!rateOk"
        class="h-9 w-20 rounded-lg border bg-surface px-2.5 text-right tabular-nums focus:outline-none focus:ring-2"
        :class="rateOk ? 'border-line focus:border-primary focus:ring-primary/30' : 'border-danger focus:ring-danger/30'">
      <label for="pr-step">{{ t('pr.roundUp') }}</label>
      <select id="pr-step" v-model.number="formula.step" class="h-9 rounded-lg border border-line bg-surface px-2 focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary/30">
        <option v-for="s in STEPS" :key="s" :value="s">{{ t('pr.stepBaht', { n: s }) }}</option>
      </select>
      <button v-if="formulaChanged" type="button" class="btn min-h-9 px-3 text-xs" :disabled="!rateOk || formulaSaving" @click="saveFormula">{{ t('pr.saveFormula') }}</button>
    </template>
    <p v-else class="font-medium">{{ t('pr.formula') }} <span class="tabular-nums">{{ shopFormula.rate }}</span> {{ t('pr.roundUp') }} {{ t('pr.stepBaht', { n: shopFormula.step }) }}</p>
    <button type="button" class="btn min-h-9 px-3 text-xs sm:ml-auto" :disabled="!canFill" @click="fillPage">{{ t('pr.fillPage') }}</button>
    <p class="w-full text-xs text-ink/60">{{ t('pr.formulaNote') }}
      <span v-if="isAdmin && formulaChanged" class="font-medium text-warning">{{ t('pr.formulaTrying') }}</span>
      <span v-else-if="shopFormula.updated_at">{{ t('pr.formulaBy', { name: shopFormula.updated_by || '–', at: fmtDateTime(shopFormula.updated_at) }) }}</span></p>
  </div>

  <p v-if="message.text" role="status" class="rounded-xl px-4 py-3 text-sm font-medium" :class="message.tone === 'err' ? 'bg-danger-soft text-danger' : 'bg-success/10 text-success'">{{ message.text }}</p>

  <div v-if="list.status.value === 'loading' && !items.length" role="status" :aria-label="t('state.loading')" class="card space-y-3 p-4"><div v-for="n in 8" :key="n" class="skeleton h-12"></div></div>
  <ErrorState v-else-if="list.status.value === 'error'" @retry="list.load()" />
  <StateBox v-else-if="!items.length && f.search.trim()" icon="search" :title="t('state.noResultTitle')" :body="t('state.noResultBody')" />
  <StateBox v-else-if="!items.length" icon="check" :title="t('pr.doneTitle')" :body="t('pr.doneBody')" />
  <template v-else>
    <div class="card overflow-x-auto" :class="list.status.value === 'loading' && 'opacity-60'">
      <table class="w-full min-w-[56rem] text-sm">
        <thead class="border-b border-line text-left text-xs font-semibold uppercase tracking-wide text-ink/60">
          <tr>
            <th class="px-4 py-3">{{ t('pr.book') }}</th>
            <th class="px-4 py-3">ISBN</th>
            <th class="px-4 py-3 text-right">{{ t('pr.cover') }}</th>
            <th class="px-4 py-3 text-right">{{ t('pr.current') }}</th>
            <th class="w-36 px-4 py-3">{{ t('pr.new') }}</th>
            <th class="w-32 px-4 py-3">{{ t('pr.cost') }}</th>
          </tr>
        </thead>
        <tbody>
          <template v-for="r in rows" :key="r.key">
            <tr v-if="r.head" class="border-t-2 border-line bg-secondary/30">
              <td colspan="6" class="px-4 py-2.5">
                <div class="flex flex-wrap items-center gap-x-3 gap-y-2">
                  <p class="min-w-0 flex-1">
                    <strong class="font-semibold">{{ seriesName(r.b) || '–' }}</strong>
                    <span class="ml-2 text-xs text-ink/60">{{ t('pr.seriesCount', { missing: num(r.b.series_missing), total: num(r.b.series_books) }) }}</span>
                  </p>
                  <form v-if="r.b.series_missing" class="flex items-center gap-2" @submit.prevent="askSeries(r.b)">
                    <label class="sr-only" :for="'sp' + r.b.series_id">{{ t('pr.seriesPrice') }}</label>
                    <input :id="'sp' + r.b.series_id" v-model="seriesPrice[r.b.series_id]" type="text" inputmode="decimal" :placeholder="t('pr.seriesPrice')"
                      class="h-9 w-32 rounded-lg border border-line bg-surface px-2.5 text-right tabular-nums focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary/30">
                    <button type="submit" class="btn min-h-9 whitespace-nowrap px-3 text-xs" :disabled="!String(seriesPrice[r.b.series_id] ?? '').trim()">{{ t('pr.applySeries') }}</button>
                  </form>
                </div>
              </td>
            </tr>
            <tr v-else class="border-t border-line/60 align-middle">
              <td class="px-4 py-2">
                <div class="flex min-w-0 items-center gap-3">
                  <Cover :src="r.b.cover_url" :title="bookName(r.b)" kind="books" class="h-12 w-9 shrink-0 rounded-md" />
                  <p class="min-w-0"><span class="block truncate font-medium">{{ bookName(r.b) }}</span>
                    <span v-if="r.b.volume_label" class="text-xs text-ink/60">{{ t('book.volume') }} {{ r.b.volume_label }}</span></p>
                </div>
              </td>
              <td class="whitespace-nowrap px-4 py-2 tabular-nums text-ink/70">{{ r.b.isbn }}</td>
              <td class="whitespace-nowrap px-4 py-2 text-right tabular-nums">
                <template v-if="yen[r.b.id] != null">
                  <span class="text-ink/60">¥{{ num(yen[r.b.id]) }}</span>
                  <button v-if="suggest(r.b) != null" type="button" class="ml-2 rounded-md px-1.5 py-0.5 font-semibold text-primary hover:bg-primary/10"
                    :aria-label="t('pr.useSuggestion', { price: baht(suggest(r.b)), name: bookName(r.b) })" @click="useSuggestion(r.b)">→ {{ baht(suggest(r.b)) }}</button>
                </template>
                <span v-else class="text-ink/40">{{ r.b.id in yen ? '–' : '' }}</span>
              </td>
              <td class="whitespace-nowrap px-4 py-2 text-right tabular-nums" :class="r.b.price == null && 'text-ink/50'">{{ r.b.price == null ? '–' : baht(r.b.price) }}</td>
              <td class="px-4 py-2">
                <label class="sr-only" :for="'p' + r.b.id">{{ t('pr.new') }} {{ bookName(r.b) }}</label>
                <input :id="'p' + r.b.id" v-model="edits[r.b.id]" data-price-input type="text" inputmode="decimal" autocomplete="off" :placeholder="suggest(r.b) == null ? '' : String(suggest(r.b))"
                  class="h-9 w-full rounded-lg border bg-surface px-2.5 text-right tabular-nums focus:outline-none focus:ring-2"
                  :class="invalid(edits[r.b.id]) ? 'border-danger focus:ring-danger/30' : 'border-line focus:border-primary focus:ring-primary/30'"
                  :aria-invalid="invalid(edits[r.b.id])" :aria-describedby="belowCost(r.b) ? 'bc' + r.b.id : undefined" @keydown.enter.prevent="nextInput">
                <p v-if="belowCost(r.b)" :id="'bc' + r.b.id" class="mt-1 text-xs font-medium text-warning">{{ t('pr.belowCost') }}</p>
              </td>
              <td class="px-4 py-2">
                <label class="sr-only" :for="'c' + r.b.id">{{ t('pr.cost') }} {{ bookName(r.b) }}</label>
                <input :id="'c' + r.b.id" v-model="costEdits[r.b.id]" data-cost-input type="text" inputmode="decimal" autocomplete="off"
                  :placeholder="r.b.cost == null ? '' : String(r.b.cost)"
                  class="h-9 w-full rounded-lg border bg-surface px-2.5 text-right tabular-nums focus:outline-none focus:ring-2"
                  :class="invalid(costEdits[r.b.id]) ? 'border-danger focus:ring-danger/30' : 'border-line focus:border-primary focus:ring-primary/30'"
                  :aria-invalid="invalid(costEdits[r.b.id])" @keydown.enter.prevent="nextInput">
              </td>
            </tr>
          </template>
        </tbody>
      </table>
    </div>
    <div class="flex flex-wrap items-center gap-3">
      <p class="text-sm text-ink/60">{{ t('del.total', { n: num(total) }) }}</p>
      <Pager v-if="pages > 1" inline :page="page" :pages="pages" @go="go" />
    </div>
  </template>

  <div v-if="dirty.length" class="sticky bottom-3 z-20 flex flex-wrap items-center gap-3 rounded-2xl border border-line bg-surface p-3 shadow-[var(--shadow-card)]">
    <p class="min-w-0 flex-1 text-sm font-semibold">{{ t('pr.pending', { n: num(dirty.length) }) }}
      <span v-if="hasInvalid" class="ml-2 font-medium text-danger">{{ t('pr.priceInvalid') }}</span></p>
    <button type="button" class="btn" :disabled="saving" @click="discard">{{ t('action.cancel') }}</button>
    <button type="button" class="btn btn-primary" :disabled="saving || hasInvalid" @click="saveAll"><Icon name="check" :size="16" />{{ t('pr.save') }}</button>
  </div>

  <PriceImportDialog v-if="importing" @close="importing = false" @done="imported" />
  <ConfirmDialog v-if="toSeries" tone="primary" :title="t('pr.seriesTitle')"
    :body="t('pr.seriesBody', { name: toSeries.name, n: num(toSeries.n), price: baht(toSeries.price) })"
    :confirm-label="t('pr.applySeries')" :error-text="t('form.saveError')" :on-confirm="applySeries" @close="toSeries = null" />
</template>
