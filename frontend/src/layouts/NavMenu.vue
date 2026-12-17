<script setup>
import { computed } from 'vue'
import { useRoute } from 'vue-router'
import { t } from '@/i18n'
import { logo } from '@/utils/icons.js'
import Icon from '@/components/Icon.vue'

// Sidebar list: full (desktop, drawer) or collapsed to icons (tablet rail).
// A group (books / cards) is open only while the current page is inside it.
defineProps({ collapsed: Boolean, operator: String, jobTitle: String, loggingOut: Boolean, logoutError: Boolean })
defineEmits(['logout'])
const route = useRoute()
const p = computed(() => route.path)

const stockActions = (base) => [
  { to: base + '/receive', key: 'nav.receive', icon: 'scan', sign: '+' },
  { to: base + '/issue', key: 'nav.issue', icon: 'scan', sign: '−' },
]
const items = [
  { to: '/', key: 'nav.home', icon: 'home' },
  { to: '/books', key: 'nav.books', icon: 'book', section: 'nav.catalog', children: stockActions('/books') },
  { to: '/book-series', key: 'nav.bookSeries', icon: 'layers' },
  { to: '/cards', key: 'nav.cards', icon: 'cards', section: 'nav.cardCatalog', children: [...stockActions('/cards'), { to: '/cards/prices', key: 'nav.cardPrices', icon: 'search' }] },
  { to: '/card-sets', key: 'nav.cardSets', icon: 'layers' },
  { to: '/series', key: 'nav.series', icon: 'layers', section: 'nav.inventory' },
  { to: '/locations', key: 'nav.locations', icon: 'shelf' },
  { to: '/shelving', key: 'mv.shelve', icon: 'shelf' },
  { to: '/stock-count', key: 'nav.count', icon: 'clipboard' },
  { to: '/movements', key: 'nav.movements', icon: 'history' },
  { to: '/reports', key: 'nav.reports', icon: 'chart', section: 'nav.reporting' },
]
const openGroup = computed(() => items.find((i) => i.children && (p.value === i.to || p.value.startsWith(i.to + '/')))?.to ?? null)
const rowTone = (it) => (p.value === it.to || openGroup.value === it.to ? 'bg-secondary text-primary' : it.children?.some((c) => c.to === p.value) ? 'text-primary' : 'text-ink/80 hover:bg-secondary/60')
const kidTone = (c) => (p.value === c.to ? 'text-primary' : 'text-ink/80 hover:bg-secondary/60')
</script>

<template>
  <nav aria-label="Main" class="flex h-full flex-col gap-3 p-3">
    <div class="shrink-0 border-b border-line pb-3 pt-1" :class="collapsed ? 'flex justify-center' : 'px-2'" v-html="logo(collapsed)"></div>
    <ul class="navigation-items flex min-h-0 flex-1 flex-col gap-0.5 overflow-y-auto" :class="collapsed ? '' : 'pr-1'">
      <li v-for="it in items" :key="it.to">
        <p v-if="it.section && !collapsed" class="px-2.5 pb-1 pt-3 text-xs font-semibold text-ink/65">{{ t(it.section) }}</p>
        <RouterLink :to="it.to" :title="t(it.key)" :aria-current="p === it.to ? 'page' : undefined"
          class="flex min-h-10 items-center gap-3 rounded-xl px-2.5 text-sm font-medium transition-colors duration-300" :class="[collapsed ? 'justify-center' : '', rowTone(it)]">
          <Icon :name="it.icon" :size="19" /><span :class="collapsed ? 'sr-only' : ''">{{ t(it.key) }}</span>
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
    <div class="shrink-0 space-y-2 border-t border-line pt-3">
      <div v-if="operator || (jobTitle && !collapsed)" class="flex items-center gap-2.5"
        :class="collapsed ? 'justify-center' : 'px-2'" :title="collapsed ? [operator, jobTitle].filter(Boolean).join(' · ') : undefined">
        <span v-if="operator" class="grid size-9 shrink-0 place-items-center rounded-full bg-secondary font-bold text-primary" aria-hidden="true">{{ operator[0] }}</span>
        <div v-if="!collapsed" class="min-w-0">
          <p v-if="operator" class="truncate text-sm font-semibold" :title="operator">{{ operator }}</p>
          <p v-if="jobTitle" class="break-words text-xs text-ink/65">{{ jobTitle }}</p>
        </div>
      </div>
      <button type="button" class="btn w-full justify-start gap-2 !px-2 text-sm text-danger"
        :class="collapsed ? '!justify-center' : ''" :aria-label="t('auth.logout')" :title="t('auth.logout')"
        :disabled="loggingOut" @click="$emit('logout')">
        <Icon name="logout" :size="18" /><span v-if="!collapsed">{{ t('auth.logout') }}</span>
      </button>
      <p v-if="logoutError" role="alert" class="text-xs text-danger" :class="{ 'sr-only': collapsed }">{{ t('state.errorBody') }}</p>
    </div>
  </nav>
</template>

<style scoped>
.navigation-items:lang(en) { text-transform: capitalize; }
</style>
