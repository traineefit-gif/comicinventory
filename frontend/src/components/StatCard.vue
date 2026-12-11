<script setup>
import { computed } from 'vue'
import { t } from '@/i18n'
import Icon from '@/components/Icon.vue'

const tones = {
  primary: { ic: 'layers', bg: 'bg-primary', from: 'from-blue-50' },
  success: { ic: 'check', bg: 'bg-success', from: 'from-green-50' },
  warning: { ic: 'alert', bg: 'bg-warning', from: 'from-orange-50' },
  danger: { ic: 'x', bg: 'bg-danger', from: 'from-red-50' },
  purple: { ic: 'box', bg: 'bg-violet-500', from: 'from-violet-50' },
}
const props = defineProps({ tone: String, label: String, value: Number, change: Number, to: String, loading: Boolean, unit: String, ic: String, sub: String })
const c = computed(() => tones[props.tone])
</script>

<template>
  <component :is="to ? 'RouterLink' : 'div'" :to="to" class="card card-hover flex items-center gap-3 bg-linear-to-r to-white p-4" :class="c.from">
    <span class="flex h-12 w-12 shrink-0 items-center justify-center rounded-full text-white" :class="c.bg"><Icon :name="ic ?? c.ic" :size="24" /></span>
    <span class="min-w-0 flex-1">
      <span class="block text-sm font-medium text-ink/70">{{ label }}</span>
      <span v-if="loading" class="skeleton mt-1 block h-7 w-24"></span>
      <template v-else>
        <span class="flex flex-wrap items-baseline gap-x-2">
          <span class="text-2xl font-bold">{{ value == null ? '–' : Number(value).toLocaleString() }}</span>
          <span class="text-sm text-ink/70">{{ unit ?? t('unit.books') }}</span>
          <span v-if="typeof change === 'number'" class="text-xs font-semibold" :class="change >= 0 ? 'text-success' : 'text-danger'">{{ change >= 0 ? '↑' : '↓' }} {{ Math.abs(change) }}%</span>
        </span>
        <span v-if="sub" class="mt-0.5 block truncate text-xs text-ink/60">{{ sub }}</span>
      </template>
    </span>
    <Icon v-if="to" name="chevronRight" :size="18" class="text-ink/40" />
  </component>
</template>
