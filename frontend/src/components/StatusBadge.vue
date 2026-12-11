<script setup>
import { computed } from 'vue'
import { t } from '@/i18n'

const props = defineProps({ status: String })
const map = { in_stock: ['status.in', 'bg-success'], low_stock: ['status.low', 'bg-warning'], out_of_stock: ['status.out', 'bg-danger'] }
const m = computed(() => map[props.status])
</script>

<template>
  <span v-if="m" class="rounded-full px-2.5 py-1 text-xs font-semibold text-white" :class="m[1]">{{ t(m[0]) }}</span>
</template>
