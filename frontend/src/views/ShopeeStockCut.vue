<script setup>
import { computed, reactive, ref, watch } from 'vue'
import { RouterLink } from 'vue-router'
import { api } from '@/api'
import { t } from '@/i18n'
import { baht, fmtDateTime, num } from '@/utils/format.js'
import { useLoader } from '@/composables/useLoader.js'
import ConfirmDialog from '@/components/ConfirmDialog.vue'
import Cover from '@/components/Cover.vue'
import ErrorState from '@/components/ErrorState.vue'
import Icon from '@/components/Icon.vue'
import StateBox from '@/components/StateBox.vue'

// Stock cut from Shopee sales: the server suggests which books each order took, a person ticks and confirms.
// Copies are issued dated to the order; a book already cut for an order is never cut twice.
const since = ref('')
const view = ref('todo') // todo | done | all
const list = useLoader((signal) => api.shopeeStockCut(since.value ? { since: since.value } : {}, signal))
list.load()

// ticked books per order: { [order_sn]: Set of "lineIndex:bookId" }
const picked = reactive({})
const key = (i, b) => i + ':' + b.book_id
const cutIds = (o) => new Set((o.cut ?? []).map((m) => m.book_id))
watch(() => list.data.value, (d) => {
  if (!d) return
  if (!since.value) since.value = d.since
  for (const o of d.orders ?? []) {
    const done = cutIds(o)
    picked[o.order_sn] = new Set(o.items.flatMap((it, i) => (it.cut.checked ? it.cut.books.filter((b) => !done.has(b.book_id)).map((b) => key(i, b)) : [])))
  }
})

const orders = computed(() => list.data.value?.orders ?? [])
const cancelledCut = (o) => o.status === 'cancelled' && o.cut && !o.returned
// an order is open while a book it matched is not cut yet, or it was cancelled after a cut
const cuttable = (o) => {
  const done = cutIds(o)
  return o.items.some((it) => it.cut.books.some((b) => b.ok && !done.has(b.book_id)))
}
const state = (o) => (cancelledCut(o) ? 'cancelled' : o.cut ? (cuttable(o) ? 'partly' : 'done') : 'todo')
const shown = computed(() => orders.value.filter((o) => view.value === 'all' || (view.value === 'done' ? state(o) === 'done' : state(o) !== 'done')))
const counts = computed(() => ({
  todo: orders.value.filter((o) => state(o) !== 'done').length,
  done: orders.value.filter((o) => state(o) === 'done').length,
  all: orders.value.length,
}))

function toggle(o, i, b) {
  const s = picked[o.order_sn]
  const k = key(i, b)
  if (s.has(k)) s.delete(k)
  else s.add(k)
}
// the lines to send: one per book (a book named by two lines of one order adds up)
function chosen(o) {
  const byBook = new Map()
  o.items.forEach((it, i) => it.cut.books.forEach((b) => {
    if (!picked[o.order_sn]?.has(key(i, b))) return
    const prev = byBook.get(b.book_id)
    byBook.set(b.book_id, prev
      ? { ...prev, quantity: prev.quantity + b.copies, total: prev.total + b.unit_price * b.copies }
      : { book_id: b.book_id, quantity: b.copies, total: b.unit_price * b.copies })
  }))
  return [...byBook.values()].map((l) => ({ book_id: l.book_id, quantity: l.quantity, unit_price: Math.round((l.total / l.quantity) * 100) / 100 }))
}
const copiesOf = (o) => chosen(o).reduce((s, l) => s + l.quantity, 0)

const confirm = ref(null) // { kind: 'cut' | 'return', order }
const message = ref('')
const errorText = ref('')
async function runCut() {
  const o = confirm.value.order
  errorText.value = ''
  try {
    await api.shopeeCutOrder(o.order_sn, chosen(o))
  } catch (e) {
    errorText.value = /not enough stock/.test(e.reason ?? '') ? t('cut.errStock') : /already cut/.test(e.reason ?? '') ? t('cut.errDone') : t('cut.errSave')
    throw e
  }
  message.value = t('cut.saved', { n: num(copiesOf(o)), order: o.order_sn })
  list.load()
}
async function runReturn() {
  const o = confirm.value.order
  errorText.value = ''
  try { await api.shopeeReturnOrder(o.order_sn) } catch (e) { errorText.value = t('cut.errSave'); throw e }
  message.value = t('cut.returned', { order: o.order_sn })
  list.load()
}

const KIND = {
  exact: null,
  set: 'cut.kSet',
  partial: 'cut.kPartial',
  card: 'cut.kCard',
  no_match: 'cut.kNoMatch',
  not_in_inventory: 'cut.kNotIn',
  volume_unknown: 'cut.kVolUnknown',
}
const STATUS = { confirmed: ['sp.st.confirmed', 'bg-primary'], to_ship: ['sp.st.to_ship', 'bg-warning'], cancelled: ['sp.st.cancelled', 'bg-danger'] }
const vol = (b) => (b.volume_label ? t('sp.vol', { v: b.volume_label }) : t('cut.single'))
const plainName = (s) => String(s ?? '').replace(/^\s*\[[^\]]*\]\s*/, '')
</script>

<template>
  <div class="flex flex-wrap items-start gap-3">
    <div class="min-w-0">
      <h1 class="flex items-center gap-2 text-2xl font-bold"><Icon name="upload" :size="26" />{{ t('cut.title') }}</h1>
      <p class="mt-1 max-w-3xl text-sm text-ink/70">{{ t('cut.subtitle') }}</p>
    </div>
    <RouterLink to="/shopee" class="btn ml-auto"><Icon name="chevronLeft" :size="16" />{{ t('nav.shopee') }}</RouterLink>
  </div>

  <div class="card flex flex-wrap items-center gap-3 p-3">
    <label class="flex items-center gap-2 text-sm font-semibold">{{ t('cut.since') }}
      <input v-model="since" type="date" class="h-10 rounded-xl border border-line bg-surface px-3 text-sm" @change="list.load()">
    </label>
    <p class="flex-1 text-xs text-ink/60">{{ t('cut.sinceHelp') }}</p>
    <div role="tablist" :aria-label="t('cut.title')" class="flex rounded-xl border border-line bg-surface p-0.5">
      <button v-for="k in ['todo', 'done', 'all']" :key="k" type="button" role="tab" :aria-selected="view === k"
        class="min-h-9 rounded-lg px-3 text-sm font-semibold transition-colors" :class="view === k ? 'bg-primary text-white' : 'text-ink/70 hover:bg-secondary'"
        @click="view = k">{{ t('cut.v.' + k) }} <span class="tabular-nums opacity-80">{{ counts[k] }}</span></button>
    </div>
  </div>

  <p v-if="message" role="status" class="msg-in card flex items-center gap-2 p-3 text-sm font-semibold text-success"><Icon name="check" :size="18" />{{ message }}</p>

  <div v-if="list.status.value === 'loading' && !list.data.value" class="space-y-3"><div v-for="n in 3" :key="n" class="card skeleton h-40"></div></div>
  <ErrorState v-else-if="list.status.value === 'error'" @retry="list.load" />
  <StateBox v-else-if="!shown.length" icon="check" :title="t(view === 'done' ? 'cut.emptyDone' : 'cut.emptyTodo')" :body="t('cut.emptyBody')" />

  <template v-else>
  <article v-for="o in shown" :key="o.order_sn" class="card fade-in space-y-3 p-4">
    <header class="flex flex-wrap items-center gap-x-3 gap-y-1">
      <h2 class="font-mono text-sm font-bold">{{ o.order_sn }}</h2>
      <span class="rounded-full px-2 py-1 text-xs font-semibold leading-none text-white" :class="STATUS[o.status]?.[1]">{{ t(STATUS[o.status]?.[0] ?? 'sp.st.other') }}</span>
      <span class="text-sm text-ink/70">{{ fmtDateTime(o.ordered_at) }}</span>
      <span class="text-sm font-semibold">{{ baht(o.total) }}</span>
      <span v-if="state(o) === 'done'" class="ml-auto inline-flex items-center gap-1 text-sm font-semibold text-success"><Icon name="check" :size="16" />{{ t('cut.isDone') }}</span>
      <span v-else-if="state(o) === 'partly'" class="ml-auto text-sm font-semibold text-warning">{{ t('cut.isPartly') }}</span>
    </header>

    <p v-if="cancelledCut(o)" role="alert" class="flex flex-wrap items-center gap-2 rounded-xl bg-danger-soft p-3 text-sm font-medium text-danger">
      <Icon name="alert" :size="18" />{{ t('cut.cancelledAfter') }}
      <button type="button" class="btn btn-danger ml-auto" @click="errorText = ''; confirm = { kind: 'return', order: o }">{{ t('cut.return') }}</button>
    </p>

    <ul class="divide-y divide-line">
      <li v-for="(it, i) in o.items" :key="i" class="py-2.5">
        <div class="flex flex-wrap items-baseline gap-x-2 text-sm">
          <span class="min-w-0 flex-1 font-medium">{{ plainName(it.name) }}</span>
          <span v-if="it.option" class="text-xs text-ink/60">{{ it.option }}</span>
          <span class="whitespace-nowrap text-xs text-ink/70">{{ it.quantity }} × {{ baht(it.price) }}</span>
        </div>
        <p v-if="KIND[it.cut.kind]" class="mt-1 flex items-center gap-1.5 text-xs font-medium" :class="it.cut.books.length ? 'text-warning' : 'text-ink/60'">
          <Icon :name="it.cut.books.length ? 'info' : 'alert'" :size="14" />{{ t(KIND[it.cut.kind], { v: it.cut.missing.join(', ') }) }}
          <RouterLink v-if="!it.cut.books.length" :to="it.cut.kind === 'card' ? '/cards/issue' : '/books/issue'" class="ml-1 text-primary hover:underline">{{ t('cut.manual') }}</RouterLink>
        </p>
        <div v-if="it.cut.books.length" class="mt-2 flex flex-wrap gap-2">
          <label v-for="b in it.cut.books" :key="b.book_id"
            class="flex min-w-[13rem] max-w-full flex-1 items-center gap-2.5 rounded-xl border p-2 text-xs transition-colors sm:flex-none"
            :class="cutIds(o).has(b.book_id) ? 'border-success/40 bg-success/5' : picked[o.order_sn]?.has(key(i, b)) ? 'border-primary bg-secondary/50' : 'border-line'">
            <input v-if="!cutIds(o).has(b.book_id)" type="checkbox" class="size-4" :disabled="!b.ok || o.status === 'cancelled'"
              :checked="picked[o.order_sn]?.has(key(i, b))" @change="toggle(o, i, b)">
            <Icon v-else name="check" :size="16" class="text-success" />
            <Cover :src="b.cover_url" :title="it.cut.set?.title" :volume="b.volume_label" class="h-10 w-7 shrink-0 rounded" />
            <span class="min-w-0 flex-1 space-y-0.5">
              <span class="block font-semibold">{{ vol(b) }} <span class="font-normal text-ink/70">× {{ b.copies }} · {{ baht(b.unit_price) }}</span></span>
              <span v-if="cutIds(o).has(b.book_id)" class="block text-success">{{ t('cut.bookDone') }}</span>
              <span v-else-if="b.stock == null" class="block text-ink/60">{{ t('cut.uncounted') }}</span>
              <span v-else-if="!b.ok" class="block text-danger">{{ t('cut.short', { n: b.stock }) }}</span>
              <span v-else class="block text-ink/60">{{ t('sp.left', { n: b.stock }) }}</span>
              <span v-if="b.changed_after && !cutIds(o).has(b.book_id)" class="block text-warning">{{ t('cut.changedAfter') }}</span>
            </span>
          </label>
        </div>
      </li>
    </ul>

    <footer v-if="o.status !== 'cancelled' && cuttable(o)" class="flex flex-wrap items-center justify-end gap-3 border-t border-line pt-3">
      <span class="text-sm text-ink/70">{{ t('cut.selected', { n: num(copiesOf(o)) }) }}</span>
      <button type="button" class="btn btn-primary" :disabled="!copiesOf(o)" @click="errorText = ''; confirm = { kind: 'cut', order: o }">
        <Icon name="upload" :size="16" />{{ t('cut.cut', { n: num(copiesOf(o)) }) }}
      </button>
    </footer>
  </article>
  </template>

  <ConfirmDialog v-if="confirm?.kind === 'cut'" tone="primary" :title="t('cut.confirmTitle')"
    :body="t('cut.confirmBody', { n: num(copiesOf(confirm.order)), order: confirm.order.order_sn, date: fmtDateTime(confirm.order.ordered_at) })"
    :confirm-label="t('cut.cut', { n: num(copiesOf(confirm.order)) })" :error-text="errorText" :on-confirm="runCut" @close="confirm = null" />
  <ConfirmDialog v-if="confirm?.kind === 'return'" tone="primary" :title="t('cut.returnTitle')"
    :body="t('cut.returnBody', { order: confirm.order.order_sn })" :confirm-label="t('cut.return')" :error-text="errorText" :on-confirm="runReturn" @close="confirm = null" />
</template>
