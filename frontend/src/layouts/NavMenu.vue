<script setup>
import { computed } from 'vue'
import { useRoute } from 'vue-router'
import { t } from '@/i18n'
import { logo } from '@/utils/icons.js'
import Icon from '@/components/Icon.vue'

// Sidebar list: full (desktop, drawer) or collapsed to icons (tablet rail).
// A group (books / cards) is open only while the current page is inside it.
const props = defineProps({ collapsed: Boolean, operator: String, jobTitle: String, role: String, loggingOut: Boolean, logoutError: Boolean })
defineEmits(['logout'])
const route = useRoute()
const p = computed(() => route.path)

const stockActions = (base) => [
  { to: base + '/receive', key: 'nav.receive', icon: 'scan', sign: '+' },
  { to: base + '/issue', key: 'nav.issue', icon: 'scan', sign: '−' },
]
const items = [
  { to: '/', key: 'nav.home', icon: 'home' },
  { to: '/books', key: 'nav.books', icon: 'book', section: 'nav.catalog', children: [...stockActions('/books'), { to: '/books/prices', key: 'nav.prices', icon: 'money' }] },
  { to: '/book-series', key: 'nav.bookSeries', icon: 'layers' },
  { to: '/cards', key: 'nav.cards', icon: 'cards', section: 'nav.cardCatalog', children: stockActions('/cards') },
  { to: '/locations', key: 'nav.locations', icon: 'shelf', section: 'nav.inventory' },
  { to: '/shelving', key: 'mv.shelve', icon: 'shelf' },
  { to: '/stock-count', key: 'nav.count', icon: 'clipboard' },
  { to: '/movements', key: 'nav.movements', icon: 'history' },
  { to: '/reports', key: 'nav.reports', icon: 'chart', section: 'nav.reporting' },
  { to: '/sales', key: 'sr.title', icon: 'money', children: [{ to: '/sales/shopee', key: 'sr.compareNav', icon: 'copy' }] },
  { to: '/shopee', key: 'nav.shopee', icon: 'box', children: [{ to: '/shopee/report', key: 'rpt.title', icon: 'chart' }] },
  { to: '/deletions', key: 'nav.deletions', icon: 'trash' },
]
const openGroup = computed(() => items.find((i) => i.children && (p.value === i.to || p.value.startsWith(i.to + '/')))?.to ?? null)
// active page: solid pill with a light bar on its left; a group whose sub-page is open: tinted
const rowState = (it) => (p.value === it.to ? 'active' : openGroup.value === it.to ? 'group' : '')
const kidTone = (c) => (p.value === c.to ? 'bg-primary/15 text-primary' : 'text-ink/75 hover:bg-white/5 hover:text-ink')
const roleLabel = computed(() => props.jobTitle || (props.role ? t(props.role === 'admin' ? 'nav.admin' : 'nav.operator') : ''))
</script>

<template>
  <nav aria-label="Main" class="sidebar relative flex h-full flex-col gap-3 overflow-hidden p-3">
    <div class="relative shrink-0 pb-1 pt-1.5" :class="collapsed ? 'flex justify-center' : 'px-2'" v-html="logo(collapsed)"></div>
    <ul class="navigation-items relative flex min-h-0 flex-1 flex-col gap-1 overflow-y-auto" :class="collapsed ? '' : 'pl-2 pr-1'">
      <li v-for="it in items" :key="it.to">
        <p v-if="it.section && !collapsed" class="px-3 pb-1.5 pt-3 text-[13px] font-semibold tracking-wide text-ink/55">{{ t(it.section) }}</p>
        <p v-else-if="it.section" class="mx-auto my-2 h-px w-8 bg-line" aria-hidden="true"></p>
        <RouterLink :to="it.to" :title="t(it.key)" :aria-current="p === it.to ? 'page' : undefined" :data-state="rowState(it)" :data-rail="collapsed || undefined"
          class="nav-row flex min-h-11 items-center gap-3 rounded-xl px-3 text-[15px] font-medium" :class="collapsed ? 'justify-center !px-0' : ''">
          <Icon :name="it.icon" :size="20" /><span :class="collapsed ? 'sr-only' : 'truncate'">{{ t(it.key) }}</span>
        </RouterLink>
        <div v-if="it.children && !collapsed" class="nav-kids" :data-open="openGroup === it.to">
          <div>
            <ul class="ml-5 mt-1 flex flex-col gap-0.5 border-l border-line pl-2.5">
              <li v-for="c in it.children" :key="c.key">
                <RouterLink :to="c.to" :aria-current="p === c.to ? 'page' : undefined" class="flex min-h-9 items-center gap-2 rounded-lg px-2 text-sm font-medium transition-colors duration-300" :class="kidTone(c)">
                  <span class="flex w-4 justify-center text-primary" aria-hidden="true"><Icon v-if="c.sign === '+'" name="plus" :size="15" :sw="2.5" /><Icon v-else-if="c.sign === '−'" name="minus" :size="15" :sw="2.5" /></span>
                  <Icon :name="c.icon" :size="16" /><span class="truncate">{{ t(c.key) }}</span>
                </RouterLink>
              </li>
            </ul>
          </div>
        </div>
      </li>
    </ul>

    <!-- user card: avatar with an online dot, name and role, logout inside -->
    <div class="user-card relative shrink-0 rounded-2xl border border-line p-2.5" :class="collapsed ? 'flex flex-col items-center gap-2 !p-1.5' : 'space-y-2.5'">
      <div v-if="operator" class="flex items-center gap-3" :class="collapsed ? 'justify-center' : 'px-0.5'" :title="collapsed ? [operator, roleLabel].filter(Boolean).join(' · ') : undefined">
        <span class="relative shrink-0" aria-hidden="true">
          <span class="grid size-10 place-items-center rounded-full bg-gradient-to-br from-primary to-violet-500 text-base font-bold text-white ring-2 ring-white/15">{{ operator[0] }}</span>
          <span class="absolute bottom-0 right-0 size-3 rounded-full bg-success ring-2 ring-[var(--color-surface)]"></span>
        </span>
        <div v-if="!collapsed" class="min-w-0">
          <p class="truncate text-[15px] font-semibold leading-tight" :title="operator">{{ operator }}</p>
          <p v-if="roleLabel" class="mt-0.5 truncate text-xs text-ink/60" :title="roleLabel">{{ roleLabel }}</p>
        </div>
      </div>
      <button type="button" class="logout-btn flex min-h-10 w-full items-center justify-center gap-2 rounded-xl border border-line text-sm font-semibold"
        :class="collapsed ? '!min-h-9 !w-9' : ''" :aria-label="t('auth.logout')" :title="t('auth.logout')"
        :disabled="loggingOut" :aria-busy="loggingOut" @click="$emit('logout')">
        <Icon name="logout" :size="16" /><span v-if="!collapsed">{{ t('auth.logout') }}</span>
      </button>
      <p v-if="logoutError" role="alert" class="text-xs text-danger" :class="{ 'sr-only': collapsed }">{{ t('state.errorBody') }}</p>
    </div>
  </nav>
</template>
