<script setup>
import { computed, reactive, ref } from 'vue'
import { api } from '@/api'
import { shelfUri } from '@/utils/art.js'
import { t } from '@/i18n'
import { LOCATION_STATUS } from '@/utils/locationStatus.js'
import { FIELD as field } from '@/utils/ui.js'
import { search } from '@/stores/search.js'
import { useListPage } from '@/composables/useListPage.js'
import { useLoader } from '@/composables/useLoader.js'
import ActionMenu from '@/components/ActionMenu.vue'
import ConfirmDialog from '@/components/ConfirmDialog.vue'
import LocationDetail from '@/components/items/LocationDetail.vue'
import ShelfQrDownload from '@/components/items/ShelfQrDownload.vue'
import ShelfQrPdfDialog from '@/components/items/ShelfQrPdfDialog.vue'
import EmptyState from '@/components/EmptyState.vue'
import ErrorState from '@/components/ErrorState.vue'
import Icon from '@/components/Icon.vue'
import LocationBadge from '@/components/items/LocationBadge.vue'
import Modal from '@/components/Modal.vue'
import Pager from '@/components/Pager.vue'
import Skeletons from '@/components/Skeletons.vue'
import StatCard from '@/components/StatCard.vue'
import StatusTabs from '@/components/StatusTabs.vue'
import SortSelect from '@/components/SortSelect.vue'
import ViewToggle from '@/components/ViewToggle.vue'

const TABS = [['all', 'tab.all', 'primary'], ['active', 'loc.active', 'success'], ['inactive', 'loc.inactive', 'warning'], ['empty', 'loc.empty', 'purple']]
const ZONES = ['มังงะ', 'การ์ดเกม'] // a new shelf is either manga (code B-<floor><shelf>) or card games

const SORTS = [['code', 'sort.code'], ['latest', 'sort.latest']]
const list = useListPage({ fetcher: (p, signal) => api.listLocations(p, signal), limit: 12, sort: 'code', viewKey: 'view:locations' })
const ZONE_TABS = [['all', 'loc.zoneAll', 'primary'], ['มังงะ', 'loc.zoneBooks', 'primary'], ['การ์ดเกม', 'loc.zoneCards', 'primary']]
const stats = useLoader((signal) => api.locationsSummary(signal, list.zone.value))
stats.load()
const refresh = () => { list.reload(); stats.load() }
// tab counts come from the summary, not from the (filtered) list
const tabCounts = computed(() => { const d = stats.data.value; return d && { all: d.total, active: d.active, inactive: d.inactive, empty: d.empty } })

const toDelete = ref(null)
const detail = ref(null)
const creating = ref(false)
const qrDialog = ref(false)
const form = reactive({ code: '', zone: 'มังงะ', floor: '', shelf: '', status: 'empty', capacity: 100 })
const formError = ref('')
const saving = ref(false)
const searching = computed(() => !!search.value || list.status.value !== 'all' || list.zone.value !== 'all')
function setZone(z) { list.setZone(z); stats.load() }
const unit = computed(() => t('unit.locations'))
const img = (l) => l.image_url || shelfUri(l.code, l.status)

function openCreate() { Object.assign(form, { code: '', zone: 'มังงะ', floor: '', shelf: '', status: 'empty', capacity: 100 }); formError.value = ''; creating.value = true }
const whole = (v) => { const n = Number(v); return Number.isInteger(n) && n >= 1 && n <= 99 ? n : null }
// B-<floor><shelf no> for manga, C-<floor><shelf no> for card games: floor 1 + shelf 1 -> B-101 / C-101
const prefix = computed(() => (form.zone === 'มังงะ' ? 'B' : 'C'))
const shelfCode = computed(() => (whole(form.floor) && whole(form.shelf) ? `${prefix.value}-${whole(form.floor)}${String(whole(form.shelf)).padStart(2, '0')}` : ''))
async function save() {
  const floor = whole(form.floor)
  if (floor == null) { formError.value = t('loc.floorInvalid'); return }
  if (whole(form.shelf) == null) { formError.value = t('loc.shelfInvalid'); return }
  const capacity = Number(form.capacity)
  if (!Number.isInteger(capacity) || capacity < 1 || capacity > 9999) { formError.value = t('ld.capInvalid'); return }
  saving.value = true
  formError.value = ''
  try {
    await api.createLocation({ zone: form.zone, floor, shelf_no: whole(form.shelf), status: form.status, capacity })
    creating.value = false
    list.setPage(1)
    stats.load()
  } catch (e) { formError.value = e.status === 409 ? t('form.codeDuplicate') : t('form.saveError') } finally { saving.value = false }
}
const confirmDelete = async () => { await api.removeLocation(toDelete.value.id); refresh() }
</script>

<template>
  <div class="mb-4 flex flex-wrap items-center gap-3">
    <h1 class="flex items-center gap-2 text-2xl font-bold"><Icon name="shelf" :size="28" />{{ t('nav.locations') }}</h1>
    <div class="ml-auto flex flex-wrap items-center justify-end gap-2">
      <button type="button" class="btn" @click="qrDialog = true"><Icon name="scan" :size="18" />{{ t('sh.createQr') }}</button>
      <button type="button" class="btn btn-primary" @click="openCreate"><Icon name="plus" :size="18" :sw="2.5" />{{ t('loc.create') }}</button>
    </div>
  </div>
  <div class="mb-4 grid grid-cols-1 gap-4 min-[480px]:grid-cols-2 xl:grid-cols-4">
    <StatCard tone="primary" ic="shelf" :label="t('loc.statTotal')" :value="stats.data.value?.total" :unit="unit" :loading="stats.status.value === 'loading'" />
    <StatCard tone="success" :label="t('loc.statActive')" :value="stats.data.value?.active" :unit="unit" :loading="stats.status.value === 'loading'" />
    <StatCard tone="warning" ic="pause" :label="t('loc.statInactive')" :value="stats.data.value?.inactive" :unit="unit" :loading="stats.status.value === 'loading'" />
    <StatCard tone="purple" :label="t('loc.statEmpty')" :value="stats.data.value?.empty" :unit="unit" :loading="stats.status.value === 'loading'" />
  </div>
  <div class="card mb-4 flex flex-wrap items-center gap-3 p-3">
    <StatusTabs :model-value="list.zone.value" :defs="ZONE_TABS" @update:model-value="setZone" />
    <span class="hidden h-6 w-px bg-line sm:block" />
    <StatusTabs :model-value="list.status.value" :counts="tabCounts" :defs="TABS" @update:model-value="list.setStatus" />
    <div class="ml-auto flex items-center gap-2">
      <SortSelect :model-value="list.sort.value" :options="SORTS" @update:model-value="list.setSort" />
      <ViewToggle v-model="list.view.value" />
    </div>
  </div>

  <Skeletons v-if="list.state.value === 'loading'" :view="list.view.value" :count="8" />
  <ErrorState v-else-if="list.state.value === 'error'" @retry="list.reload" />
  <EmptyState v-else-if="!list.items.value.length" :searching="searching" @clear="search = ''; list.setStatus('all'); setZone('all')" />
  <template v-else>
    <div :class="list.view.value === 'grid' ? 'grid grid-cols-1 gap-4 min-[480px]:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4' : 'flex flex-col gap-3'">
      <article v-for="l in list.items.value" :key="l.id" class="card card-hover" :class="[list.view.value === 'list' ? 'flex items-center gap-4 p-3' : 'flex flex-col p-2', LOCATION_STATUS[l.status]?.card]">
        <template v-if="list.view.value === 'list'">
          <img :src="img(l)" :alt="l.code" loading="lazy" class="aspect-[5/3] w-32 shrink-0 rounded-lg bg-secondary object-cover" :class="LOCATION_STATUS[l.status]?.img">
          <div class="min-w-0 flex-1 space-y-1">
            <h3 class="flex items-center gap-2 font-bold"><span class="size-3 shrink-0 rounded-full" :class="LOCATION_STATUS[l.status]?.cls"></span>{{ l.code }}</h3>
            <span class="flex items-center gap-1.5 text-sm text-ink/80"><Icon name="shelf" :size="16" />{{ t('loc.zone') }} : {{ l.zone }}<template v-if="l.floor"> · {{ t('loc.floorLine', { n: l.floor }) }}</template></span>
            <div class="sm:hidden"><LocationBadge :status="l.status" /></div>
            <div class="sm:hidden"><ShelfQrDownload :code="l.code" /></div>
          </div>
          <div class="hidden sm:block"><LocationBadge :status="l.status" class="!px-3 !py-1.5 !text-sm" /></div>
          <button type="button" class="btn hidden !min-h-9 whitespace-nowrap !px-2 !text-[13px] sm:inline-flex" @click="detail = l">{{ t('action.detail') }}<Icon name="chevronRight" :size="14" /></button>
          <div class="hidden sm:block"><ShelfQrDownload :code="l.code" /></div>
          <ActionMenu @delete="toDelete = l" />
        </template>
        <template v-else>
          <div class="relative">
            <img :src="img(l)" :alt="l.code" loading="lazy" class="aspect-[5/3] w-full rounded-xl bg-secondary object-cover" :class="LOCATION_STATUS[l.status]?.img">
            <LocationBadge :status="l.status" class="absolute right-2 top-2 !px-3 !py-1.5 !text-sm shadow-md" />
          </div>
          <div class="flex items-end justify-between gap-2 px-1.5 pb-1 pt-3">
            <div class="min-w-0 space-y-1">
              <h3 class="flex items-center gap-2 text-lg font-bold leading-tight"><span class="size-3 shrink-0 rounded-full" :class="LOCATION_STATUS[l.status]?.cls"></span>{{ l.code }}</h3>
              <span class="flex items-center gap-1.5 text-sm text-ink/80"><Icon name="shelf" :size="16" />{{ t('loc.zone') }} : {{ l.zone }}<template v-if="l.floor"> · {{ t('loc.floorLine', { n: l.floor }) }}</template></span>
            </div>
          </div>
          <div class="flex flex-wrap items-center gap-1 px-1.5 pb-1 pt-2">
            <button type="button" class="btn !min-h-9 flex-1 whitespace-nowrap !px-2 !text-[13px]" @click="detail = l">{{ t('action.detail') }}<Icon name="chevronRight" :size="14" /></button>
            <ShelfQrDownload :code="l.code" />
            <ActionMenu @delete="toDelete = l" />
          </div>
        </template>
      </article>
    </div>
    <Pager :page="list.page.value" :pages="list.pages.value" @go="list.setPage" />
  </template>

  <Modal v-if="creating" :locked="saving" @close="creating = false">
    <form class="space-y-4 p-6" novalidate @submit.prevent="save">
      <h2 id="dlg-title" class="text-lg font-bold">{{ t('loc.create') }}</h2>
      <label class="block text-sm font-medium">{{ t('loc.zoneLabel') }}
        <select v-model="form.zone" data-autofocus :class="field"><option v-for="z in ZONES" :key="z" :value="z">{{ z }}</option></select>
      </label>
      <div class="grid grid-cols-2 gap-3">
        <label class="block text-sm font-medium">{{ t('loc.floor') }}<input v-model="form.floor" type="number" min="1" max="99" inputmode="numeric" :class="field"></label>
        <label class="block text-sm font-medium">{{ form.zone === 'มังงะ' ? t('loc.shelfNo') : t('loc.shelfNoCards') }}<input v-model="form.shelf" type="number" min="1" max="99" inputmode="numeric" :class="field"></label>
      </div>
      <p class="rounded-xl bg-secondary px-4 py-2.5 text-sm">{{ t('loc.codePreview') }} <b class="text-primary">{{ shelfCode || prefix + '-___' }}</b></p>
      <label class="block text-sm font-medium">{{ t('form.status') }}
        <select v-model="form.status" :class="field"><option v-for="(v, k) in LOCATION_STATUS" :key="k" :value="k">{{ t(v.key) }}</option></select>
      </label>
      <label class="block text-sm font-medium">{{ t('ld.capLabel') }}<input v-model="form.capacity" type="number" min="1" max="9999" inputmode="numeric" :class="field"></label>
      <p v-if="formError" role="alert" class="text-sm font-medium text-danger">{{ formError }}</p>
      <div class="flex justify-end gap-2">
        <button type="button" class="btn" @click="creating = false">{{ t('action.cancel') }}</button>
        <button type="submit" class="btn btn-primary" :disabled="saving">{{ t('form.save') }}</button>
      </div>
    </form>
  </Modal>
  <ShelfQrPdfDialog v-if="qrDialog" @close="qrDialog = false" />
  <LocationDetail v-if="detail" :location="detail" @close="detail = null" @changed="list.reload()" />
  <ConfirmDialog v-if="toDelete" :title="t('dialog.deleteTitle')" :body="t('dialog.deleteBody', { name: toDelete.code })" :confirm-label="t('action.confirmDelete')" :on-confirm="confirmDelete" @close="toDelete = null" />
</template>
