<script setup>
import { computed } from 'vue'
import Icon from '@/components/Icon.vue'
import { t } from '@/i18n'
import { STOCK_STATUS } from '@/utils/stockStatus.js'

const props = defineProps({ quantity: Number, status: String, unit: String })
const tone = computed(() => props.quantity == null ? STOCK_STATUS.not_counted : STOCK_STATUS[props.status] ?? STOCK_STATUS.not_counted)
</script>

<template>
  <span class="flex flex-wrap items-center gap-x-1.5 gap-y-1 text-sm text-ink/80">
    <Icon name="box" :size="16" class="shrink-0" aria-hidden="true" />
    <span>{{ t('book.remaining') }}</span>
    <span class="stock-amount inline-flex min-h-7 min-w-7 shrink-0 items-center justify-center rounded-full border px-1.5 text-xs font-bold tabular-nums" :class="tone.outline" :data-status="quantity == null ? 'not_counted' : status">
      <span v-if="quantity == null" aria-hidden="true">–</span>
      <template v-else>{{ quantity }}</template>
    </span>
    <span>{{ quantity == null ? t('status.notCounted') : unit }}</span>
  </span>
</template>
