<script setup>
import { t } from '@/i18n'
import Icon from '@/components/Icon.vue'

// shown on the issue pages while a Shopee order is attached (see useShopeeLink)
defineProps({ order: { type: String, required: true } })
defineEmits(['clear'])
</script>

<template>
  <div role="status" class="card flex flex-wrap items-center gap-3 border-primary/40 bg-secondary/40 p-3 text-sm">
    <Icon name="box" :size="20" class="shrink-0 text-primary" />
    <p class="min-w-0 flex-1"><span class="font-semibold">{{ t('sl.title', { order }) }}</span> <span class="text-ink/70">{{ t('sl.body') }}</span></p>
    <button type="button" class="btn" @click="$emit('clear')">{{ t('sl.clear') }}</button>
  </div>
</template>
