<script setup>
import { t } from '@/i18n'

// defs: [[key, i18nKey, tone]], counts: { key: n } (optional)
defineProps({ modelValue: String, counts: Object, defs: { type: Array, default: () => [['all', 'tab.all', 'primary'], ['in_stock', 'tab.in', 'success'], ['low_stock', 'tab.low', 'warning'], ['out_of_stock', 'tab.out', 'danger'], ['not_counted', 'tab.notCounted', 'muted']] } })
defineEmits(['update:modelValue'])
</script>

<template>
  <div role="tablist" class="flex flex-wrap gap-2">
    <button v-for="[k, label, tone] in defs" :key="k" type="button" role="tab" :aria-selected="modelValue === k" :data-tone="tone"
      class="tab-pill inline-flex min-h-10 items-center gap-2 rounded-full px-4 text-sm font-semibold" @click="$emit('update:modelValue', k)">
      <span v-if="k !== 'all'" class="tab-dot"></span>{{ t(label) }}<template v-if="counts?.[k] != null"> ({{ counts[k] }})</template>
    </button>
  </div>
</template>
