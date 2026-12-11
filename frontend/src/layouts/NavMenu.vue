<script setup>
import { computed } from 'vue'
import { useRoute } from 'vue-router'
import { t } from '@/i18n'
import { logo } from '@/utils/icons.js'
import Icon from '@/components/Icon.vue'

// Sidebar list: full (desktop, drawer) or collapsed to icons (tablet rail).
// A group (books / cards) is open only while the current page is inside it.
defineProps({ collapsed: Boolean })
const route = useRoute()
const p = computed(() => route.path)

const stockActions = (base) => [
  { to: base + '/receive', key: 'nav.receive', icon: 'scan', sign: '+' },
  { to: base + '/issue', key: 'nav.issue', icon: 'scan', sign: '−' },
  { to: '/locations', key: 'nav.organize', icon: 'box' }, // shelving opens the shelf locations page
]
const items = [
  { to: '/', key: 'nav.home', icon: 'home' },
  { to: '/books', key: 'nav.books', icon: 'book', children: stockActions('/books') },
  { to: '/cards', key: 'nav.cards', icon: 'cards', children: stockActions('/cards') },
  { to: '/series', key: 'nav.series', icon: 'layers' },
  { to: '/locations', key: 'nav.locations', icon: 'shelf' },
  { to: '/movements', key: 'nav.movements', icon: 'history' },
  { to: '/reports', key: 'nav.reports', icon: 'chart' },
]
const openGroup = computed(() => items.find((i) => i.children && (p.value === i.to || p.value.startsWith(i.to + '/')))?.to ?? null)
const rowTone = (it) => (p.value === it.to || openGroup.value === it.to ? 'bg-secondary text-primary' : it.children?.some((c) => c.to === p.value) ? 'text-primary' : 'text-ink/80 hover:bg-secondary/60')
const kidTone = (c) => (p.value === c.to ? 'text-primary' : 'text-ink/80 hover:bg-secondary/60')
</script>

<template>
  <nav aria-label="Main" class="flex h-full flex-col gap-6 overflow-y-auto p-4">
    <div class="pt-1" :class="collapsed ? 'flex justify-center' : 'px-2'" v-html="logo(collapsed)"></div>
    <ul class="flex flex-col gap-1">
      <li v-for="it in items" :key="it.to">
        <RouterLink :to="it.to" :title="t(it.key)" :aria-current="p === it.to ? 'page' : undefined"
          class="flex min-h-11 items-center gap-3 rounded-xl px-3 text-[15px] font-medium transition-colors duration-300" :class="[collapsed ? 'justify-center' : '', rowTone(it)]">
          <Icon :name="it.icon" /><span :class="collapsed ? 'sr-only' : ''">{{ t(it.key) }}</span>
        </RouterLink>
        <div v-if="it.children && !collapsed" class="nav-kids" :data-open="openGroup === it.to">
          <div>
            <ul class="mt-1 flex flex-col rounded-xl border border-line bg-bg/40 px-2 py-1">
              <li v-for="(c, i) in it.children" :key="c.key" :class="i ? 'border-t border-line' : ''">
                <RouterLink :to="c.to" :aria-current="p === c.to ? 'page' : undefined" class="flex min-h-10 items-center gap-2 rounded-lg px-2 text-sm font-medium transition-colors duration-300" :class="kidTone(c)">
                  <span class="flex w-4 justify-center text-primary" aria-hidden="true"><Icon v-if="c.sign === '+'" name="plus" :size="16" :sw="2.5" /><Icon v-else-if="c.sign === '−'" name="minus" :size="16" :sw="2.5" /></span>
                  <Icon :name="c.icon" :size="18" /><span>{{ t(c.key) }}</span>
                </RouterLink>
              </li>
            </ul>
          </div>
        </div>
      </li>
    </ul>
  </nav>
</template>
