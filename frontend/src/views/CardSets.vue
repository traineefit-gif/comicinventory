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
import { t } from '@/i18n'
import { search } from '@/stores/search.js'

// Card sets / expansions, shown like the book series page: a list of sets, and the cards of the set you open.
const limit = 12
const list = useListPage({ fetcher: api.listCardSets, limit, sort: 'code', viewKey: 'view:card-sets' })
const selected = ref(null)
const cardPage = ref(1)
let trigger = null
const cards = useLoader((signal) => api.cardSetCards(selected.value.id, { page: cardPage.value, limit }, signal))
const cardPages = computed(() => Math.max(1, Math.ceil((cards.data.value?.total ?? 0) / limit)))

function openSet(s, button) {
  trigger = button
  selected.value = s
  cardPage.value = 1
  cards.load()
}
function goCardPage(p) {
  cardPage.value = p
  cards.load()
}
function closeSet() {
  selected.value = null
  nextTick(() => trigger?.focus())
}
</script>

<template>
  <PageBanner icon="layers" :title="t('nav.cardSets')" :subtitle="t('cs.subtitle')" />
  <Skeletons v-if="list.state.value === 'loading'" view="grid" :count="6" />
  <ErrorState v-else-if="list.state.value === 'error'" @retry="list.reload" />
  <EmptyState v-else-if="!list.items.value.length" :searching="!!search" @clear="search = ''" />
  <template v-else>
    <ul class="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-3">
      <li v-for="s in list.items.value" :key="s.id" class="min-w-0">
        <button type="button" class="card card-hover flex h-full w-full items-center gap-3 p-3 text-left focus-visible:ring-2 focus-visible:ring-primary" @click="openSet(s, $event.currentTarget)">
          <Cover :src="s.cover_url" :title="s.code" kind="cards" class="aspect-[5/7] w-[4.5rem] shrink-0 rounded-lg" />
          <span class="min-w-0 flex-1 space-y-1">
            <strong class="block break-words font-semibold">{{ s.name || s.code }}</strong>
            <span class="block break-words text-sm font-medium text-ink/80">{{ s.code }} · {{ s.game }}</span>
            <span class="block text-sm text-ink/70">{{ t('cs.count', { n: s.cards, q: s.quantity ?? 0 }) }}</span>
          </span>
          <Icon name="chevronRight" :size="18" class="shrink-0 text-ink/60" />
        </button>
      </li>
    </ul>
    <Pager :page="list.page.value" :pages="list.pages.value" @go="list.setPage" />
  </template>

  <Modal v-if="selected" width="max-w-2xl" labelledby="set-title" @close="closeSet">
    <div class="space-y-4 p-4 sm:p-5">
      <div class="flex items-start justify-between gap-3">
        <div class="min-w-0">
          <h2 id="set-title" class="break-words text-xl font-bold">{{ selected.name || selected.code }}</h2>
          <p class="mt-1 break-words text-sm font-medium text-ink/80">{{ selected.code }} · {{ selected.game }}<template v-if="selected.release_year"> · {{ selected.release_year }}</template></p>
          <p class="mt-1 text-sm text-ink/70">{{ t('cs.count', { n: selected.cards, q: selected.quantity ?? 0 }) }}</p>
        </div>
        <button type="button" class="btn w-10 shrink-0 !px-0" data-autofocus :aria-label="t('action.close')" @click="closeSet"><Icon name="x" :size="18" /></button>
      </div>
      <p v-if="cards.status.value === 'loading'" role="status" class="text-sm text-ink/70">{{ t('state.loading') }}</p>
      <ErrorState v-else-if="cards.status.value === 'error'" @retry="cards.load()" />
      <EmptyState v-else-if="!cards.data.value?.items.length" />
      <template v-else>
        <ul class="divide-y divide-line">
          <li v-for="c in cards.data.value.items" :key="c.id" class="flex items-center gap-3 py-3">
            <Cover :src="c.cover_url" :title="c.title" kind="cards" class="aspect-[5/7] w-12 shrink-0 rounded-md" />
            <div class="min-w-0 flex-1 space-y-1">
              <p class="break-words font-semibold">{{ c.title }}</p>
              <p v-if="c.subtitle" class="truncate text-xs text-ink/70">{{ c.subtitle }}</p>
              <div class="flex flex-wrap items-center gap-2">
                <StatusBadge :status="c.status" />
                <StockQuantity :quantity="c.quantity" :status="c.status" :unit="t('unit.cards')" />
              </div>
            </div>
          </li>
        </ul>
        <Pager :page="cardPage" :pages="cardPages" @go="goCardPage" />
      </template>
    </div>
  </Modal>
</template>
