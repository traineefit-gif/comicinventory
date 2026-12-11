<script setup>
import { computed, ref, watch } from 'vue'
import { coverUri } from '@/utils/art.js'
import Icon from '@/components/Icon.vue'

// Cover image. Books fall back to a generated cover when the URL is missing or fails; other items to an icon.
const props = defineProps({ src: String, title: String, volume: [Number, String], kind: { type: String, default: 'books' } })
const failed = ref(false)
watch(() => props.src, () => { failed.value = false })
const hue = computed(() => [...(props.title ?? '')].reduce((h, ch) => (h * 31 + ch.charCodeAt(0)) % 360, 7))
const generated = computed(() => coverUri({ title: props.title ?? '', volume: props.volume ?? 1, hue: hue.value, motif: 'slash' }))
const shown = computed(() => (props.src && !failed.value ? props.src : props.kind === 'books' ? generated.value : null))
</script>

<template>
  <img v-if="shown" :src="shown" :alt="title" loading="lazy" referrerpolicy="no-referrer" class="bg-secondary object-cover" @error="failed = true">
  <div v-else class="flex items-center justify-center bg-secondary text-primary"><Icon :name="kind === 'cards' ? 'cards' : 'book'" :size="36" /></div>
</template>
