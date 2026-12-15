<script setup>
import { ref } from 'vue'
import Icon from '@/components/Icon.vue'
import { t } from '@/i18n'
import { downloadShelfQr } from '@/utils/shelfQr.js'

const props = defineProps({ code: { type: String, required: true } })
const busy = ref(false)
const failed = ref(false)

async function save() {
  if (busy.value) return
  busy.value = true
  failed.value = false
  try {
    await downloadShelfQr(props.code)
  } catch {
    failed.value = true
  } finally {
    busy.value = false
  }
}
</script>

<template>
  <div>
    <button type="button" class="btn !min-h-9 gap-1.5 whitespace-nowrap !px-2.5 !text-[13px]"
      :aria-label="t('sh.downloadQr') + ' ' + code" :disabled="busy" @click="save">
      <Icon name="download" :size="16" />{{ t(busy ? 'state.loading' : 'sh.downloadQr') }}
    </button>
    <p v-if="failed" role="alert" class="mt-1 text-xs text-danger">{{ t('sh.qrFailed') }}</p>
  </div>
</template>
