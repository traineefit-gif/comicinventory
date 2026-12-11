<script setup>
import { t } from '@/i18n'
import Icon from '@/components/Icon.vue'

const view = defineModel({ type: String })
</script>

<template>
  <div role="group" class="flex gap-1 rounded-xl bg-secondary/60 p-1">
    <button v-for="v in ['grid', 'list']" :key="v" type="button" :aria-label="t('view.' + v)" :title="t('view.' + v)" :aria-pressed="view === v"
      class="flex h-9 w-9 items-center justify-center rounded-lg" :class="view === v ? 'bg-primary text-white' : 'text-primary hover:bg-surface'" @click="view = v">
      <Icon :name="v" :size="18" />
    </button>
  </div>
</template>
