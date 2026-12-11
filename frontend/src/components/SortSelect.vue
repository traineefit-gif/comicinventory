<script setup>
import { t } from '@/i18n'

// options: [[value, i18nKey]]
defineProps({ modelValue: String, options: Array })
defineEmits(['update:modelValue'])
</script>

<template>
  <label class="flex items-center gap-2 rounded-xl border border-line bg-surface px-3 text-sm font-medium">
    <span class="hidden sm:inline">{{ t('sort.label') }}:</span>
    <select :value="modelValue" :aria-label="t('sort.label')" class="h-10 bg-transparent pr-1 font-semibold focus:outline-none" @change="$emit('update:modelValue', $event.target.value)">
      <option v-for="[value, key] in options" :key="value" :value="value">{{ t(key) }}</option>
    </select>
  </label>
</template>
