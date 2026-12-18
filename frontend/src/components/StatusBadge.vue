<script setup>
import { computed } from 'vue'
import { t } from '@/i18n'
import { STOCK_STATUS } from '@/utils/stockStatus.js'

const props = defineProps({ status: String })
const m = computed(() => STOCK_STATUS[props.status])
</script>

<template>
  <span v-if="m" class="rounded-full px-2 py-1 text-xs font-semibold leading-none text-white" :class="m.fill">{{ t(m.label) }}</span>
</template>
