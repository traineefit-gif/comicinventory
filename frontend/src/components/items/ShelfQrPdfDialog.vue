<script setup>
import { computed, ref } from 'vue'
import { api } from '@/api'
import ErrorState from '@/components/ErrorState.vue'
import Icon from '@/components/Icon.vue'
import Modal from '@/components/Modal.vue'
import { useLoader } from '@/composables/useLoader.js'
import { t } from '@/i18n'
import { downloadShelfQrPdf } from '@/utils/shelfQrPdf.js'

defineEmits(['close'])
const loader = useLoader(api.allLocations)
const search = ref('')
const selected = ref([])
const busy = ref(false)
const error = ref(false)
const shelves = computed(() => loader.data.value ?? [])
const visible = computed(() => {
  const term = search.value.trim().toLowerCase()
  return shelves.value.filter(shelf => [shelf.code, shelf.zone].some(value => value?.toLowerCase().includes(term)))
})
loader.load()

function selectVisible() {
  selected.value = [...new Set([...selected.value, ...visible.value.map(shelf => shelf.id)])]
}

async function save() {
  if (busy.value || !selected.value.length) return
  const selectedIds = new Set(selected.value)
  const codes = shelves.value.filter(shelf => selectedIds.has(shelf.id)).map(shelf => shelf.code)
  if (!codes.length) return
  busy.value = true
  error.value = false
  try {
    await downloadShelfQrPdf(codes)
  } catch {
    error.value = true
  } finally {
    busy.value = false
  }
}
</script>

<template>
  <Modal labelledby="shelf-qr-title" width="max-w-lg" :locked="busy" @close="$emit('close')">
    <form class="space-y-4 p-4 sm:p-6" @submit.prevent="save">
      <div>
        <h2 id="shelf-qr-title" class="text-xl font-bold">{{ t('sh.createQr') }}</h2>
        <p class="mt-1 text-sm text-ink/70">{{ t('sh.pdfHint') }}</p>
      </div>
      <p v-if="loader.status.value === 'loading'" role="status">{{ t('state.loading') }}</p>
      <ErrorState v-else-if="loader.status.value === 'error'" @retry="loader.load()" />
      <fieldset v-else :disabled="busy" class="min-w-0 space-y-3">
        <label class="block text-sm font-semibold">
          {{ t('sh.filterShelves') }}
          <input v-model="search" type="search" data-autofocus class="mt-1 h-11 w-full rounded-xl border border-line bg-surface px-3" placeholder="B-301">
        </label>
        <div class="flex flex-wrap gap-2">
          <button type="button" class="btn !min-h-9" :disabled="!visible.length" @click="selectVisible">{{ t('sh.selectVisible') }}</button>
          <button type="button" class="btn !min-h-9" :disabled="!selected.length" @click="selected = []">{{ t('sh.clearSelection') }}</button>
        </div>
        <ul v-if="visible.length" class="max-h-64 divide-y divide-line overflow-y-auto rounded-xl border border-line">
          <li v-for="shelf in visible" :key="shelf.id">
            <label class="flex min-w-0 cursor-pointer items-center gap-3 px-3 py-2.5 hover:bg-secondary">
              <input v-model="selected" type="checkbox" :value="shelf.id" class="size-4 accent-primary">
              <span class="font-semibold">{{ shelf.code }}</span>
              <span class="text-sm text-ink/70">{{ shelf.zone }}</span>
            </label>
          </li>
        </ul>
        <p v-else class="text-sm text-ink/70">{{ t('sh.noShelves') }}</p>
      </fieldset>
      <p v-if="error" role="alert" class="text-sm text-danger">{{ t('sh.pdfFailed') }}</p>
      <div class="flex flex-wrap items-center justify-end gap-2">
        <span class="mr-auto text-sm text-ink/70" aria-live="polite">{{ t('sh.selectedShelves', { n: selected.length }) }}</span>
        <button type="button" class="btn" :disabled="busy" @click="$emit('close')">{{ t('action.close') }}</button>
        <button type="submit" class="btn btn-primary" :disabled="busy || !selected.length">
          <Icon name="download" :size="16" />{{ t(busy ? 'state.loading' : 'sh.downloadPdf') }}
        </button>
      </div>
    </form>
  </Modal>
</template>
