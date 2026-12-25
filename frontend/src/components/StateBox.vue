<script setup>
import Icon from '@/components/Icon.vue'

defineProps({ icon: String, title: String, body: String })
</script>

<template>
  <div class="fade-in card flex flex-col items-center gap-2 px-5 py-9 text-center">
    <span class="flex size-11 items-center justify-center rounded-full bg-secondary text-primary"><Icon :name="icon" :size="22" /></span>
    <h3 class="text-lg font-bold">{{ title }}</h3>
    <p v-if="body" class="max-w-sm text-sm text-ink/70">{{ body }}</p>
    <slot />
  </div>
</template>
