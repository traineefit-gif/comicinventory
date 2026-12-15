<script setup>
import { computed, ref, watch } from 'vue'
import { t } from '@/i18n'
import Icon from '@/components/Icon.vue'

// Prev / page numbers (with …) / next, plus a box to jump straight to any page.
// inline: no top margin, aligned right (for a row that already has other content)
const props = defineProps({ page: Number, pages: Number, inline: Boolean })
const emit = defineEmits(['go'])

const list = computed(() => {
  const n = props.pages, p = props.page
  if (n <= 7) return Array.from({ length: n }, (_, i) => i + 1)
  const keep = [...new Set([1, n, p - 1, p, p + 1].filter((x) => x >= 1 && x <= n))].sort((a, b) => a - b)
  const out = []
  let last = 0
  for (const x of keep) { if (x - last > 1) out.push(x - last === 2 ? x - 1 : '…'); out.push(x); last = x }
  return out
})

const jump = ref(String(props.page))
watch(() => props.page, (p) => { jump.value = String(p) })
const go = (p) => { if (p >= 1 && p <= props.pages && p !== props.page) emit('go', p) }
function submit() {
  const n = Math.round(Number(jump.value))
  if (!Number.isFinite(n) || jump.value === '') { jump.value = String(props.page); return }
  const p = Math.min(props.pages, Math.max(1, n))
  jump.value = String(p)
  go(p)
}
</script>

<template>
  <nav v-if="pages > 1" :aria-label="t('page.nav')" class="flex flex-wrap items-center gap-1.5" :class="inline ? 'ml-auto justify-end' : 'mt-6 justify-center'">
    <button type="button" :aria-label="t('page.prev')" class="btn !min-h-9 w-9 !px-0" :disabled="page <= 1" @click="go(page - 1)"><Icon name="chevronLeft" :size="16" /></button>
    <template v-for="(p, i) in list" :key="i">
      <span v-if="p === '…'" class="px-1 text-ink/60" aria-hidden="true">…</span>
      <button v-else type="button" :aria-current="p === page ? 'page' : undefined" :aria-label="t('page.of', { p, n: pages })" class="btn !min-h-9 min-w-9 !px-2" :class="p === page ? 'btn-primary' : ''" @click="go(p)">{{ p }}</button>
    </template>
    <button type="button" :aria-label="t('page.next')" class="btn !min-h-9 w-9 !px-0" :disabled="page >= pages" @click="go(page + 1)"><Icon name="chevronRight" :size="16" /></button>
    <form class="ml-2 flex items-center gap-1.5 text-sm" @submit.prevent="submit">
      <label for="pager-jump" class="text-ink/70">{{ t('page.goto') }}</label>
      <input id="pager-jump" v-model="jump" type="number" min="1" :max="pages" inputmode="numeric" class="h-9 w-16 rounded-xl border border-line bg-surface px-2 text-center font-semibold focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary/30" @blur="submit">
      <span class="text-ink/70">/ {{ pages }}</span>
    </form>
  </nav>
</template>
