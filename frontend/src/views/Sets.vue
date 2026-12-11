<script setup>
import { setTitle } from '@/utils/lang.js'
import { computed, reactive, ref } from 'vue'
import { api } from '@/api'
import { t } from '@/i18n'
import { FIELD as field } from '@/utils/ui.js'
import { search } from '@/stores/search.js'
import { useListPage } from '@/composables/useListPage.js'
import { useLoader } from '@/composables/useLoader.js'
import ActionMenu from '@/components/ActionMenu.vue'
import ConfirmDialog from '@/components/ConfirmDialog.vue'
import EmptyState from '@/components/EmptyState.vue'
import ErrorState from '@/components/ErrorState.vue'
import Icon from '@/components/Icon.vue'
import DetailRow from '@/components/DetailRow.vue'
import Modal from '@/components/Modal.vue'
import SetCollage from '@/components/items/SetCollage.vue'
import PageBanner from '@/components/PageBanner.vue'
import Pager from '@/components/Pager.vue'
import Skeletons from '@/components/Skeletons.vue'
import StatCard from '@/components/StatCard.vue'
import StatusBadge from '@/components/StatusBadge.vue'
import StatusTabs from '@/components/StatusTabs.vue'
import SortSelect from '@/components/SortSelect.vue'
import ViewToggle from '@/components/ViewToggle.vue'

const SORTS = [['latest', 'sort.latest'], ['title', 'sort.setTitle'], ['quantity', 'sort.quantity']]
const list = useListPage({ fetcher: (p, signal) => api.listSets(p, signal), limit: 10, sort: 'title', viewKey: 'view:sets' })
const stats = useLoader((signal) => api.setsSummary(signal))
stats.load()
const refresh = () => { list.reload(); stats.load() }

const detail = ref(null)
const toDelete = ref(null)
const creating = ref(false)
const form = reactive({ title: '', range: '', quantity: 0 })
const formError = ref('')
const saving = ref(false)
const searching = computed(() => !!search.value || list.status.value !== 'all')
const unit = computed(() => t('unit.sets'))

function openCreate() { Object.assign(form, { title: '', range: '', quantity: 0 }); formError.value = ''; creating.value = true }
async function save() {
  const title = form.title.trim()
  if (!title) { formError.value = t('form.nameRequired'); return }
  saving.value = true
  formError.value = ''
  try {
    await api.createSet({ title, volume_range: form.range.trim(), quantity: Math.max(0, parseInt(form.quantity, 10) || 0) })
    creating.value = false
    list.setPage(1)
    stats.load()
  } catch { formError.value = t('form.saveError') } finally { saving.value = false }
}
const confirmDelete = async () => { await api.removeSet(toDelete.value.id); refresh() }

</script>

<template>
  <div class="mb-4 flex flex-wrap items-center gap-3">
    <h1 class="flex items-center gap-2 text-2xl font-bold"><Icon name="layers" :size="28" />{{ t('nav.series') }}</h1>
    <button type="button" class="btn btn-primary ml-auto" @click="openCreate"><Icon name="plus" :size="18" :sw="2.5" />{{ t('sets.create') }}</button>
  </div>
  <PageBanner :title="t('sets.bannerTitle')" :subtitle="t('sets.bannerSub')" />
  <div class="my-4 grid grid-cols-1 gap-4 min-[480px]:grid-cols-2 xl:grid-cols-4">
    <StatCard tone="primary" :label="t('sets.statTotal')" :value="stats.data.value?.total" :unit="unit" :loading="stats.status.value === 'loading'" />
    <StatCard tone="success" :label="t('sets.statIn')" :value="stats.data.value?.in_stock" :unit="unit" :loading="stats.status.value === 'loading'" />
    <StatCard tone="warning" :label="t('sets.statLow')" :value="stats.data.value?.low_stock" :unit="unit" :loading="stats.status.value === 'loading'" />
    <StatCard tone="danger" :label="t('sets.statOut')" :value="stats.data.value?.out_of_stock" :unit="unit" :loading="stats.status.value === 'loading'" />
  </div>
  <div class="mb-4 flex flex-wrap items-center gap-3">
    <StatusTabs :model-value="list.status.value" :counts="list.counts.value" @update:model-value="list.setStatus" />
    <div class="ml-auto flex items-center gap-2">
      <SortSelect :model-value="list.sort.value" :options="SORTS" @update:model-value="list.setSort" />
      <ViewToggle v-model="list.view.value" />
    </div>
  </div>

  <Skeletons v-if="list.state.value === 'loading'" :view="list.view.value" :count="5" />
  <ErrorState v-else-if="list.state.value === 'error'" @retry="list.reload" />
  <EmptyState v-else-if="!list.items.value.length" :searching="searching" @clear="search = ''; list.setStatus('all')" />
  <template v-else>
    <div :class="list.view.value === 'grid' ? 'grid-books' : 'flex flex-col gap-3'">
      <article v-for="s in list.items.value" :key="s.id" class="card card-hover p-2" :class="list.view.value === 'list' ? 'flex items-center gap-4 !p-3' : 'flex flex-col'">
        <div class="relative" :class="list.view.value === 'list' ? 'w-28 shrink-0' : ''">
          <SetCollage :covers="s.covers" :class="list.view.value === 'list' ? 'rounded-lg' : 'rounded-xl'" />
          <span v-if="list.view.value === 'grid'" class="absolute right-2 top-2"><StatusBadge :status="s.status" /></span>
        </div>
        <template v-if="list.view.value === 'list'">
          <div class="min-w-0 flex-1 space-y-1">
            <h3 class="truncate font-semibold">{{ setTitle(s) }}</h3>
            <p class="truncate text-xs text-ink/70">{{ s.volume_range }}</p>
            <div class="flex flex-wrap items-center gap-3 sm:hidden"><StatusBadge :status="s.status" /><span class="flex items-center gap-1.5 text-sm text-ink/80"><Icon name="box" :size="16" />{{ t('book.remaining') }} {{ s.quantity ?? '–' }} {{ unit }}</span></div>
          </div>
          <div class="hidden items-center gap-4 sm:flex"><StatusBadge :status="s.status" /><span class="flex items-center gap-1.5 text-sm text-ink/80"><Icon name="box" :size="16" />{{ t('book.remaining') }} {{ s.quantity ?? '–' }} {{ unit }}</span></div>
          <button type="button" class="btn hidden !min-h-9 whitespace-nowrap !px-2 !text-[13px] sm:inline-flex" @click="detail = s">{{ t('action.detail') }}<Icon name="chevronRight" :size="14" /></button>
          <ActionMenu @delete="toDelete = s" />
        </template>
        <div v-else class="flex flex-1 flex-col gap-1 px-1.5 pb-1 pt-3">
          <h3 class="line-clamp-2 text-sm font-semibold leading-snug" :title="setTitle(s)">{{ setTitle(s) }}</h3>
          <p class="truncate text-xs text-ink/70">{{ s.volume_range }}</p>
          <div class="mt-auto pt-2"><span class="flex items-center gap-1.5 text-sm text-ink/80"><Icon name="box" :size="16" />{{ t('book.remaining') }} {{ s.quantity ?? '–' }} {{ unit }}</span></div>
          <div class="flex items-center gap-1 pt-1">
            <button type="button" class="btn !min-h-9 flex-1 whitespace-nowrap !px-2 !text-[13px]" @click="detail = s">{{ t('action.detail') }}<Icon name="chevronRight" :size="14" /></button>
            <ActionMenu @delete="toDelete = s" />
          </div>
        </div>
      </article>
    </div>
    <Pager :page="list.page.value" :pages="list.pages.value" @go="list.setPage" />
  </template>

  <Modal v-if="detail" width="max-w-lg" @close="detail = null">
    <div class="p-5">
      <SetCollage :covers="detail.covers" class="rounded-xl" />
      <h2 id="dlg-title" class="mt-4 text-lg font-bold">{{ setTitle(detail) }}</h2>
      <div class="mt-2"><StatusBadge :status="detail.status" /></div>
      <dl class="mt-3">
        <DetailRow :label="t('detail.range')">{{ detail.volume_range || '–' }}</DetailRow>
        <DetailRow :label="t('detail.quantity')">{{ detail.quantity ?? '–' }} {{ unit }}</DetailRow>
      </dl>
      <div class="mt-5 flex justify-end"><button type="button" class="btn btn-primary" data-autofocus @click="detail = null">{{ t('action.close') }}</button></div>
    </div>
  </Modal>

  <Modal v-if="creating" :locked="saving" @close="creating = false">
    <form class="space-y-4 p-6" novalidate @submit.prevent="save">
      <h2 id="dlg-title" class="text-lg font-bold">{{ t('sets.create') }}</h2>
      <label class="block text-sm font-medium">{{ t('form.name') }}<input v-model="form.title" required maxlength="120" data-autofocus :class="field"></label>
      <label class="block text-sm font-medium">{{ t('form.range') }}<input v-model="form.range" maxlength="80" :class="field"></label>
      <label class="block text-sm font-medium">{{ t('form.quantity') }}<input v-model="form.quantity" type="number" min="0" step="1" :class="field"></label>
      <p v-if="formError" role="alert" class="text-sm font-medium text-danger">{{ formError }}</p>
      <div class="flex justify-end gap-2">
        <button type="button" class="btn" @click="creating = false">{{ t('action.cancel') }}</button>
        <button type="submit" class="btn btn-primary" :disabled="saving">{{ t('form.save') }}</button>
      </div>
    </form>
  </Modal>
  <ConfirmDialog v-if="toDelete" :title="t('dialog.deleteTitle')" :body="t('dialog.deleteBody', { name: setTitle(toDelete) })" :confirm-label="t('action.confirmDelete')" :on-confirm="confirmDelete" @close="toDelete = null" />
</template>
