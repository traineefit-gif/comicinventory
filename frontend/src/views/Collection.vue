<script setup>
import { localized } from '@/utils/lang.js'
import { computed, ref, watch } from 'vue'
import { useRoute } from 'vue-router'
import { api } from '@/api'
import { t } from '@/i18n'
import { search } from '@/stores/search.js'
import { useListPage } from '@/composables/useListPage.js'
import ConfirmDialog from '@/components/ConfirmDialog.vue'
import EmptyState from '@/components/EmptyState.vue'
import ErrorState from '@/components/ErrorState.vue'
import Icon from '@/components/Icon.vue'
import ItemCard from '@/components/items/ItemCard.vue'
import ItemDetail from '@/components/items/ItemDetail.vue'
import PageBanner from '@/components/PageBanner.vue'
import Pager from '@/components/Pager.vue'
import Skeletons from '@/components/Skeletons.vue'
import StatusTabs from '@/components/StatusTabs.vue'
import SortSelect from '@/components/SortSelect.vue'
import ViewToggle from '@/components/ViewToggle.vue'

// Books or cards. On the dashboard it shows the first few items and a "view all" link;
// on its own page (paginated) it has the banner, status tabs, pagination and details.
const props = defineProps({ kind: { type: String, default: 'books' }, limit: { type: Number, default: 10 }, paginated: { type: Boolean, default: true } })
const emit = defineEmits(['changed'])
const route = useRoute()
const statusFromRoute = () => {
  const value = route.query.status
  return props.paginated && props.kind === 'books' && ['in_stock', 'low_stock', 'out_of_stock', 'not_counted'].includes(value) ? value : 'all'
}

const SORTS = [['latest', 'sort.latest'], ['title', 'sort.title'], ['quantity', 'sort.quantity']]
const list = useListPage({
  fetcher: (p, signal) => api.list(props.kind, p, signal),
  limit: props.limit,
  sort: props.paginated ? 'title' : 'latest',
  status: statusFromRoute(),
  viewKey: 'view:' + props.kind,
})
watch(() => route.query.status, () => { if (props.paginated) list.setStatus(statusFromRoute()) })
const detail = ref(null)
const toDelete = ref(null)
const searching = computed(() => !!search.value || list.status.value !== 'all')
const clearAll = () => { search.value = ''; list.setStatus('all') }
const onEdited = (item) => {
  detail.value = item
  list.reload()
  emit('changed')
}
const confirmDelete = async () => {
  await api.remove(props.kind, toDelete.value.id)
  list.reload()
  emit('changed')
}
</script>

<template>
  <section :aria-labelledby="paginated ? undefined : kind + '-heading'">
    <template v-if="paginated">
      <PageBanner :icon="kind === 'cards' ? 'cards' : 'book'" :title="t('page.' + kind)" :subtitle="t('page.' + kind + 'Sub')" />
      <div class="my-4 flex flex-wrap items-center gap-3">
        <StatusTabs :model-value="list.status.value" :counts="list.counts.value" @update:model-value="list.setStatus" />
        <div class="ml-auto flex items-center gap-2">
          <RouterLink v-if="kind === 'cards'" to="/cards/prices" class="btn gap-1.5"><Icon name="search" :size="16" />{{ t('nav.cardPrices') }}</RouterLink>
          <SortSelect :model-value="list.sort.value" :options="SORTS" @update:model-value="list.setSort" />
          <ViewToggle v-model="list.view.value" />
        </div>
      </div>
    </template>
    <div v-else class="mb-3 flex flex-wrap items-center justify-between gap-2">
      <h2 :id="kind + '-heading'" class="flex items-center gap-2 text-lg font-bold"><span class="h-5 w-1 rounded-full bg-primary"></span>{{ t(kind + '.title') }}</h2>
      <div class="flex flex-wrap items-center gap-2">
          <SortSelect :model-value="list.sort.value" :options="SORTS" @update:model-value="list.setSort" />
          <ViewToggle v-model="list.view.value" />
      </div>
    </div>

    <Skeletons v-if="list.state.value === 'loading'" :view="list.view.value" :count="Math.min(limit, 10)" />
    <ErrorState v-else-if="list.state.value === 'error'" @retry="list.reload" />
    <EmptyState v-else-if="!list.items.value.length" :searching="searching" @clear="clearAll" />
    <template v-else>
      <div :class="list.view.value === 'grid' ? (paginated ? 'grid-books' : 'grid grid-cols-2 gap-2.5 sm:grid-cols-3 lg:grid-cols-5') : 'flex flex-col gap-2.5'">
        <ItemCard v-for="it in list.items.value" :key="it.id" :item="it" :view="list.view.value" :kind="kind" with-detail :compact="!paginated" @detail="detail = $event" @delete="toDelete = $event" />
      </div>
      <Pager v-if="paginated" :page="list.page.value" :pages="list.pages.value" @go="list.setPage" />
    </template>
    <RouterLink v-if="!paginated" :to="'/' + kind" class="mt-2 inline-flex min-h-8 items-center gap-1 text-sm font-semibold text-primary hover:underline">{{ t('books.viewAll') }}<Icon name="chevronRight" :size="16" /></RouterLink>

    <ItemDetail v-if="detail" :item="detail" :kind="kind" @close="detail = null" @changed="onEdited" />
    <ConfirmDialog v-if="toDelete" :title="t('dialog.deleteTitle')" :body="t('dialog.deleteBody', { name: localized(toDelete, 'title') })" :confirm-label="t('action.confirmDelete')" :on-confirm="confirmDelete" @close="toDelete = null" />
  </section>
</template>
