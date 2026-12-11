<script setup>
import { t } from '@/i18n'

defineProps({ view: { type: String, default: 'grid' }, count: { type: Number, default: 5 }, gridClass: { type: String, default: 'grid-books' } })
</script>

<template>
  <div role="status" :aria-label="t('state.loading')" :class="view === 'grid' ? gridClass : 'flex flex-col gap-3'">
    <div v-for="n in count" :key="n" class="card p-2">
      <div class="skeleton" :class="view === 'grid' ? 'aspect-[3/4]' : 'h-20'"></div>
      <div v-if="view === 'grid'" class="skeleton mt-3 h-4 w-3/4"></div>
    </div>
  </div>
</template>
