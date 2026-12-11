<script setup>
import { t } from '@/i18n'
import Icon from '@/components/Icon.vue'
import { LOCATION_STATUS } from '@/utils/locationStatus.js'

defineProps({ status: String })
</script>

<template>
  <span v-if="LOCATION_STATUS[status]" class="inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-xs font-semibold text-white" :class="LOCATION_STATUS[status].cls">
    <Icon :name="LOCATION_STATUS[status].ic" :size="12" :sw="3" />{{ t(LOCATION_STATUS[status].key) }}
  </span>
</template>
