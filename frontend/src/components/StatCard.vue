<script setup>
import { computed } from 'vue'
import { useCountUp } from '@/composables/useCountUp.js'
import { t } from '@/i18n'
import Icon from '@/components/Icon.vue'

const tones = {
  primary: { ic: 'layers', bg: 'bg-primary', from: 'from-blue-50' },
  success: { ic: 'check', bg: 'bg-success', from: 'from-green-50' },
  warning: { ic: 'alert', bg: 'bg-warning', from: 'from-orange-50' },
  danger: { ic: 'x', bg: 'bg-danger', from: 'from-red-50' },
  purple: { ic: 'box', bg: 'bg-violet-500', from: 'from-violet-50' },
}
const props = defineProps({ tone: String, label: String, value: Number, change: Number, to: String, loading: Boolean, unit: String, ic: String, sub: String, detail: String, compact: Boolean })
const c = computed(() => tones[props.tone])
// the figure counts up when it arrives; screen readers get the final number only
const shown = useCountUp(() => props.loading ? null : props.value)
</script>

<template>
  <component :is="to ? 'RouterLink' : 'div'" :to="to" class="card card-hover flex items-center"
    :class="compact ? 'compact-stat relative min-h-[4.75rem] gap-2 overflow-hidden border border-line/70 px-2.5 py-3 sm:gap-3 sm:px-4' : ['gap-3 bg-linear-to-r to-white px-4 py-3.5', c.from]"
    :data-tone="compact ? tone : undefined">
    <span class="relative z-1 flex shrink-0 items-center justify-center rounded-full text-white" :class="[c.bg, compact ? 'size-8 sm:size-9' : 'size-10']"><Icon :name="ic ?? c.ic" :size="compact ? 18 : 20" /></span>
    <span class="relative z-1 min-w-0 flex-1">
      <span class="block text-sm font-medium text-ink/70">{{ label }}</span>
      <span v-if="loading" class="skeleton mt-1 block h-7 w-24"></span>
      <template v-else>
        <span class="fade-in flex flex-wrap items-baseline gap-x-2">
          <span class="font-bold tabular-nums" :class="compact ? 'text-lg sm:text-xl' : 'text-2xl'">
            <span aria-hidden="true">{{ shown == null ? '–' : Number(shown).toLocaleString() }}</span>
            <span class="sr-only">{{ value == null ? '–' : Number(value).toLocaleString() }}</span>
          </span>
          <span class="text-sm text-ink/70">{{ unit ?? t('unit.books') }}</span>
          <span v-if="typeof change === 'number'" class="text-xs font-semibold" :class="change >= 0 ? 'text-success' : 'text-danger'">{{ change >= 0 ? '↑' : '↓' }} {{ Math.abs(change) }}%</span>
        </span>
        <span v-if="sub" class="mt-0.5 block truncate text-xs text-ink/60">{{ sub }}</span>
        <span v-if="detail" class="mt-0.5 block text-xs text-ink/60">{{ detail }}</span>
      </template>
    </span>
    <Icon v-if="to && !compact" name="chevronRight" :size="18" class="nudge text-ink/40" />
  </component>
</template>

<style scoped>
.compact-stat { --accent: var(--color-primary); }
.compact-stat[data-tone="success"] { --accent: var(--color-success); }
.compact-stat[data-tone="warning"] { --accent: var(--color-warning); }
.compact-stat[data-tone="danger"] { --accent: var(--color-danger); }
.compact-stat::after {
  position: absolute;
  inset: 32% 0 0;
  content: '';
  pointer-events: none;
  background:
    radial-gradient(75% 100% at 105% 105%, color-mix(in srgb, var(--accent) 14%, transparent) 60%, transparent 62%),
    radial-gradient(90% 80% at -15% 114%, color-mix(in srgb, var(--accent) 8%, transparent) 61%, transparent 63%);
}
</style>
