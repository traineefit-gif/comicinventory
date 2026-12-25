<script setup>
import { computed, nextTick, ref } from 'vue'
import { api } from '@/api'
import Cover from '@/components/Cover.vue'
import EmptyState from '@/components/EmptyState.vue'
import ErrorState from '@/components/ErrorState.vue'
import Icon from '@/components/Icon.vue'
import Modal from '@/components/Modal.vue'
import PageBanner from '@/components/PageBanner.vue'
import Pager from '@/components/Pager.vue'
import Skeletons from '@/components/Skeletons.vue'
import StatusBadge from '@/components/StatusBadge.vue'
import StockQuantity from '@/components/items/StockQuantity.vue'
import { useListPage } from '@/composables/useListPage.js'
import { useLoader } from '@/composables/useLoader.js'
import { getLang, t } from '@/i18n'
import { localized } from '@/utils/lang.js'
import { ISBN_RE, normIsbn } from '@/utils/bookCode.js'

const limit = 12
// this page's own search box: a series title in any language, or the ISBN of one of its volumes
const search = ref('')
const searchTerm = computed(() => { const s = search.value.trim(); const isbn = normIsbn(s); return ISBN_RE.test(isbn) ? isbn : s })
const list = useListPage({ fetcher: api.listBookSeries, limit, sort: 'title', viewKey: 'view:book-series', searchTerm })
const selected = ref(null)
const volumePage = ref(1)
let trigger = null
const volumes = useLoader(signal => api.listSeriesBooks(selected.value.id, { page: volumePage.value, limit }, signal))
const volumePages = computed(() => Math.max(1, Math.ceil((volumes.data.value?.total ?? 0) / limit)))

function seriesAlias(series) {
  const title = localized(series, 'title').trim().toLowerCase()
  const order = getLang() === 'en' ? ['jp', 'th'] : ['en', 'jp', 'th']
  for (const lang of order) {
    const alias = series['title_' + lang]?.trim()
    if (alias && alias.toLowerCase() !== title) return alias
  }
  return ''
}

function openSeries(series, button) {
  trigger = button
  selected.value = series
  volumePage.value = 1
  volumes.load()
}

function goToVolumePage(page) {
  volumePage.value = page
  volumes.load()
}

function closeSeries() {
  selected.value = null
  nextTick(() => trigger?.focus())
}
</script>

<template>
  <PageBanner icon="layers" :title="t('nav.bookSeries')" :subtitle="t('bs.subtitle')" />
  <form role="search" class="mb-4 flex max-w-2xl items-center gap-2" @submit.prevent>
    <div class="relative min-w-0 flex-1">
      <Icon name="search" :size="19" class="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-muted" />
      <input v-model="search" type="search" maxlength="100" autocomplete="off" :aria-label="t('bs.search')" :placeholder="t('bs.search')"
        class="h-10 w-full rounded-xl border border-line bg-surface pl-10 pr-3 text-sm shadow-sm placeholder:text-muted focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary/30">
    </div>
    <p v-if="searchTerm && list.state.value !== 'loading' && list.items.value.length" role="status" class="shrink-0 text-sm text-ink/70">{{ t('bs.found', { n: list.total.value }) }}</p>
  </form>
  <Skeletons v-if="list.state.value === 'loading'" view="grid" :count="6" />
  <ErrorState v-else-if="list.state.value === 'error'" @retry="list.reload" />
  <EmptyState v-else-if="!list.items.value.length" :searching="!!search" @clear="search = ''" />
  <template v-else>
    <ul class="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-3">
      <li v-for="series in list.items.value" :key="series.id" class="min-w-0">
        <button type="button" class="card card-hover flex h-full w-full items-center gap-3 p-3 text-left focus-visible:ring-2 focus-visible:ring-primary" @click="openSeries(series, $event.currentTarget)">
          <Cover :src="series.cover_url" :title="localized(series, 'title')" class="h-24 w-[4.5rem] shrink-0 rounded-lg" />
          <span class="min-w-0 flex-1 space-y-1">
            <strong class="block break-words font-semibold">{{ localized(series, 'title') }}</strong>
            <span v-if="seriesAlias(series)" class="block break-words text-sm font-medium text-ink/80">{{ seriesAlias(series) }}</span>
            <span class="block text-sm text-ink/70">{{ t('bs.volumes', { n: series.volumes }) }}</span>
          </span>
          <Icon name="chevronRight" :size="18" class="shrink-0 text-ink/60" />
        </button>
      </li>
    </ul>
    <Pager :page="list.page.value" :pages="list.pages.value" @go="list.setPage" />
  </template>

  <Modal v-if="selected" width="max-w-2xl" labelledby="series-title" @close="closeSeries">
    <div class="space-y-4 p-4 sm:p-5">
      <div class="flex items-start justify-between gap-3">
        <div class="min-w-0">
          <h2 id="series-title" class="break-words text-xl font-bold">{{ localized(selected, 'title') }}</h2>
          <p v-if="seriesAlias(selected)" class="mt-1 break-words text-sm font-medium text-ink/80">{{ seriesAlias(selected) }}</p>
          <p class="mt-1 text-sm text-ink/70">{{ t('bs.volumes', { n: selected.volumes }) }}</p>
        </div>
        <button type="button" class="btn w-10 shrink-0 !px-0" data-autofocus :aria-label="t('action.close')" @click="closeSeries"><Icon name="x" :size="18" /></button>
      </div>
      <p v-if="volumes.status.value === 'loading'" role="status" class="text-sm text-ink/70">{{ t('state.loading') }}</p>
      <ErrorState v-else-if="volumes.status.value === 'error'" @retry="volumes.load()" />
      <EmptyState v-else-if="!volumes.data.value?.items.length" />
      <template v-else>
        <ul class="divide-y divide-line">
          <li v-for="book in volumes.data.value.items" :key="book.id" class="flex items-center gap-3 py-3">
            <Cover :src="book.cover_url" :title="localized(book, 'title')" :volume="book.volume_label" class="h-16 w-12 shrink-0 rounded-md" />
            <div class="min-w-0 flex-1 space-y-1">
              <p class="break-words font-semibold">{{ localized(book, 'title') }}<template v-if="book.volume_label"> · {{ t('book.volume') }} {{ book.volume_label }}</template></p>
              <p v-if="book.isbn" class="text-xs text-ink/70">ISBN {{ book.isbn }}</p>
              <div class="flex flex-wrap items-center gap-2">
                <StatusBadge :status="book.status" />
                <StockQuantity :quantity="book.quantity" :status="book.status" :unit="t('unit.books')" />
              </div>
            </div>
          </li>
        </ul>
        <Pager :page="volumePage" :pages="volumePages" @go="goToVolumePage" />
      </template>
    </div>
  </Modal>
</template>
