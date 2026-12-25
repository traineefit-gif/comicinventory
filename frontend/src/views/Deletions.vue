<script setup>
import { computed, reactive, ref } from 'vue'
import { api } from '@/api'
import { t } from '@/i18n'
import { fmtDateTime, num } from '@/utils/format.js'
import { useLoader } from '@/composables/useLoader.js'
import ConfirmDialog from '@/components/ConfirmDialog.vue'
import Cover from '@/components/Cover.vue'
import ErrorState from '@/components/ErrorState.vue'
import Icon from '@/components/Icon.vue'
import Pager from '@/components/Pager.vue'
import StateBox from '@/components/StateBox.vue'

// Deletion log: who deleted which book or card, and when. Rows are written by the delete itself; restore only marks them.
const LIMIT = 20
const TYPES = [['all', 'tab.all'], ['book', 'del.book'], ['card', 'del.card']]
const f = reactive({ type: 'all', search: '' })
const page = ref(1)
const list = useLoader((signal) => api.deletions({
  page: page.value, limit: LIMIT,
  ...(f.type !== 'all' && { item_type: f.type }),
  ...(f.search.trim() && { search: f.search.trim() }),
}, signal))
list.load()

let searchTimer
function refilter() { page.value = 1; list.load() }
function onSearch() { clearTimeout(searchTimer); searchTimer = setTimeout(refilter, 300) }
function go(p) { page.value = p; list.load() }
const items = computed(() => list.data.value?.items ?? [])
const total = computed(() => list.data.value?.total ?? 0)
const pages = computed(() => Math.max(1, Math.ceil(total.value / LIMIT)))
const filtered = computed(() => f.type !== 'all' || !!f.search.trim())

// Restore puts the item back with the stock and history the delete removed.
const toRestore = ref(null)
const restoreError = ref('')
const done = ref('')
async function confirmRestore() {
  restoreError.value = ''
  try {
    await api.restoreDeletion(toRestore.value.id)
  } catch (e) {
    restoreError.value = t(e.reason === 'code taken' ? 'del.restoreTaken' : e.reason === 'already restored' ? 'del.restoreAlready' : 'del.restoreError')
    if (e.reason === 'already restored') list.load()
    throw e
  }
  done.value = t('del.restoreDone', { name: toRestore.value.name })
  list.load()
}
function askRestore(d) { restoreError.value = ''; done.value = ''; toRestore.value = d }
</script>

<template>
  <div class="min-w-0">
    <h1 class="flex items-center gap-2 text-2xl font-bold"><Icon name="trash" :size="26" />{{ t('nav.deletions') }}</h1>
    <p class="mt-1 text-sm text-ink/70">{{ t('del.subtitle') }}</p>
  </div>

  <div class="card flex flex-wrap items-center gap-2 p-3">
    <div class="flex gap-1 rounded-xl bg-secondary/50 p-1" role="tablist">
      <button v-for="[k, label] in TYPES" :key="k" type="button" role="tab" :aria-selected="f.type === k"
        class="min-h-9 rounded-lg px-3.5 text-sm font-semibold" :class="f.type === k ? 'bg-surface text-primary shadow-sm' : 'text-ink/70 hover:text-ink'"
        @click="f.type = k; refilter()">{{ t(label) }}</button>
    </div>
    <label class="relative ml-auto w-full sm:w-72">
      <span class="sr-only">{{ t('del.search') }}</span>
      <Icon name="search" :size="16" class="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-ink/50" />
      <input v-model="f.search" type="search" maxlength="100" :placeholder="t('del.search')" class="h-10 w-full rounded-xl border border-line bg-surface pl-9 pr-3 text-sm focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary/30" @input="onSearch">
    </label>
  </div>

  <div v-if="list.status.value === 'loading'" role="status" :aria-label="t('state.loading')" class="card space-y-3 p-4"><div v-for="n in 6" :key="n" class="skeleton h-12"></div></div>
  <ErrorState v-else-if="list.status.value === 'error'" @retry="list.load()" />
  <StateBox v-else-if="!items.length && filtered" icon="search" :title="t('state.noResultTitle')" :body="t('state.noResultBody')" />
  <StateBox v-else-if="!items.length" icon="trash" :title="t('del.emptyTitle')" :body="t('del.emptyBody')" />
  <template v-else>
    <p v-if="done" role="status" class="rounded-xl bg-success/10 px-4 py-3 text-sm font-medium text-success">{{ done }}</p>
    <div class="card overflow-x-auto">
      <table class="w-full min-w-[60rem] text-sm">
        <thead class="border-b border-line text-left text-xs font-semibold uppercase tracking-wide text-ink/60">
          <tr>
            <th class="px-4 py-3">{{ t('del.when') }}</th>
            <th class="px-4 py-3">{{ t('del.who') }}</th>
            <th class="px-4 py-3">{{ t('del.item') }}</th>
            <th class="px-4 py-3 text-right">{{ t('del.qty') }}</th>
            <th class="px-4 py-3">{{ t('del.shelf') }}</th>
            <th class="px-4 py-3 text-right">{{ t('del.moves') }}</th>
            <th class="px-4 py-3 text-right">{{ t('del.restoreCol') }}</th>
          </tr>
        </thead>
        <tbody class="divide-y divide-line">
          <tr v-for="d in items" :key="d.id" class="align-middle">
            <td class="whitespace-nowrap px-4 py-3 tabular-nums text-ink/80">{{ fmtDateTime(d.deleted_at) }}</td>
            <td class="whitespace-nowrap px-4 py-3"><span class="inline-flex items-center gap-2" :title="d.deleted_by_name"><span aria-hidden="true" class="flex h-6 w-6 items-center justify-center rounded-full bg-secondary text-xs font-bold text-primary">{{ d.deleted_by?.[0] ?? '?' }}</span>{{ d.deleted_by }}</span></td>
            <td class="px-4 py-3">
              <div class="flex min-w-0 items-center gap-3">
                <Cover :src="d.cover_url" :title="d.name" :kind="d.item_type === 'card' ? 'cards' : 'books'" class="h-12 w-9 shrink-0 rounded-md" />
                <div class="min-w-0">
                  <p class="truncate font-medium">{{ d.name }}</p>
                  <p class="flex flex-wrap items-center gap-x-2 text-xs text-ink/60">
                    <span class="rounded-full px-2 py-0.5 font-semibold" :class="d.item_type === 'card' ? 'bg-violet-500/10 text-violet-600' : 'bg-primary/10 text-primary'">{{ t(d.item_type === 'card' ? 'del.card' : 'del.book') }}</span>
                    <span v-if="d.code" class="tabular-nums">{{ d.code }}</span>
                  </p>
                </div>
              </div>
            </td>
            <td class="px-4 py-3 text-right tabular-nums">{{ d.quantity == null ? '–' : num(d.quantity) }}</td>
            <td class="px-4 py-3 text-ink/80">{{ d.locations || '–' }}</td>
            <td class="px-4 py-3 text-right tabular-nums" :class="d.movements ? 'font-semibold text-danger' : 'text-ink/60'">{{ num(d.movements) }}</td>
            <td class="px-4 py-3 text-right">
              <p v-if="d.restored_at" class="text-xs text-ink/70">
                <span class="inline-flex items-center gap-1 rounded-full bg-success/10 px-2 py-0.5 font-semibold text-success"><Icon name="check" :size="13" />{{ t('del.restored') }}</span>
                <span class="mt-1 block whitespace-nowrap" :title="d.restored_by_name">{{ d.restored_by }} · {{ fmtDateTime(d.restored_at) }}</span>
              </p>
              <button v-else type="button" class="btn min-h-9 px-3 text-sm" @click="askRestore(d)"><Icon name="history" :size="15" />{{ t('del.restore') }}</button>
            </td>
          </tr>
        </tbody>
      </table>
    </div>
    <div class="flex flex-wrap items-center gap-3">
      <p class="text-sm text-ink/60">{{ t('del.total', { n: num(total) }) }}</p>
      <Pager v-if="pages > 1" inline :page="page" :pages="pages" @go="go" />
    </div>
  </template>
  <ConfirmDialog v-if="toRestore" tone="primary" :title="t('del.restoreTitle')"
    :body="t(toRestore.full_restore ? 'del.restoreBody' : 'del.restoreBodyBasic', { name: toRestore.name })"
    :confirm-label="t('del.restore')" :error-text="restoreError" :on-confirm="confirmRestore" @close="toRestore = null" />
</template>
