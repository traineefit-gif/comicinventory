<script setup>
import { t } from '@/i18n'
import Icon from '@/components/Icon.vue'

defineProps({ page: Number, pages: Number })
defineEmits(['go'])
</script>

<template>
  <div v-if="pages > 1" class="mt-6 flex items-center justify-center gap-3">
    <button type="button" class="btn" :disabled="page <= 1" @click="$emit('go', page - 1)"><Icon name="chevronLeft" :size="16" />{{ t('page.prev') }}</button>
    <span class="text-sm font-medium">{{ t('page.of', { p: page, n: pages }) }}</span>
    <button type="button" class="btn" :disabled="page >= pages" @click="$emit('go', page + 1)">{{ t('page.next') }}<Icon name="chevronRight" :size="16" /></button>
  </div>
</template>
