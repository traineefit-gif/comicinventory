<script setup>
import { paths } from '@/utils/icons.js'

defineProps({ name: String, size: { type: Number, default: 20 }, sw: { type: Number, default: 2 } })
</script>

<template>
  <svg :width="size" :height="size" viewBox="0 0 24 24" fill="none" stroke="currentColor" :stroke-width="sw" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path :d="paths[name]" /></svg>
</template>
