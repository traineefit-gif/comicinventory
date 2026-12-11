<script setup>
import { computed } from 'vue'
import Icon from '@/components/Icon.vue'

// Collage of the volumes in a set: 4 x 2 tiles, cycling through the available covers
const props = defineProps({ covers: Array })
const tiles = computed(() => {
  const list = (props.covers ?? []).filter(Boolean)
  return Array.from({ length: 8 }, (_, i) => (list.length ? list[i % list.length] : null))
})
</script>

<template>
  <div class="grid aspect-[4/3] w-full grid-cols-4 grid-rows-2 gap-px overflow-hidden bg-line">
    <template v-for="(src, i) in tiles" :key="i">
      <img v-if="src" :src="src" alt="" loading="lazy" referrerpolicy="no-referrer" class="h-full w-full bg-secondary object-cover" @error="$event.target.style.visibility = 'hidden'">
      <span v-else class="flex items-center justify-center bg-secondary text-primary/60"><Icon name="book" :size="14" /></span>
    </template>
  </div>
</template>
