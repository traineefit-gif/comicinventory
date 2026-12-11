<script setup>
import { ref, watch } from 'vue'
import { useRoute } from 'vue-router'
import { USER_NAME } from '@/config.js'
import { flags } from '@/utils/icons.js'
import { getLang, setLang, t } from '@/i18n'
import { search } from '@/stores/search.js'
import { theme, toggleTheme } from '@/stores/theme.js'
import Icon from '@/components/Icon.vue'
import NavMenu from '@/layouts/NavMenu.vue'

const route = useRoute()
const langs = [['en', 'English'], ['ja', '日本語'], ['th', 'ไทย']]
const drawer = ref(false)

// the box keeps what was typed; the shared search term is trimmed
const raw = ref('')
watch(raw, (v) => { search.value = v.trim() })
watch(search, (v) => { if (v === '') raw.value = '' })
watch(() => route.path, () => { drawer.value = false })
</script>

<template>
  <div class="min-h-screen">
    <!-- Desktop: full sidebar · Tablet: icon rail · Mobile: drawer -->
    <aside class="fixed bottom-3 left-3 top-3 z-30 hidden w-20 overflow-y-auto rounded-3xl bg-surface shadow-[var(--shadow-card)] md:block lg:w-64">
      <div class="hidden h-full lg:block"><NavMenu /></div>
      <div class="h-full lg:hidden"><NavMenu collapsed /></div>
    </aside>

    <div v-if="drawer" class="drawer fixed inset-0 z-40 md:!hidden">
      <div class="absolute inset-0 bg-ink/40" @click="drawer = false"></div>
      <aside class="relative h-full w-72 max-w-[85%] bg-surface shadow-xl">
        <button type="button" class="btn absolute right-3 top-4 w-10 !px-0" :aria-label="t('nav.close')" @click="drawer = false"><Icon name="close" /></button>
        <NavMenu />
      </aside>
    </div>

    <div class="md:pl-24 lg:pl-68">
      <header class="flex flex-wrap items-center gap-3 px-4 pt-4 sm:px-6">
        <button type="button" class="btn menu-btn w-10 !px-0 md:hidden" :aria-label="t('nav.open')" @click="drawer = true"><Icon name="menu" /></button>
        <div class="relative order-3 w-full min-w-0 sm:order-none sm:w-auto sm:max-w-xl sm:flex-1">
          <span class="pointer-events-none absolute left-4 top-1/2 -translate-y-1/2 text-muted"><Icon name="search" /></span>
          <input id="search" v-model="raw" type="search" :aria-label="t('search.label')" :placeholder="t('search.placeholder')"
            class="h-11 w-full rounded-full border border-line bg-surface pl-12 pr-4 text-sm shadow-sm placeholder:text-muted focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary/30">
        </div>
        <div class="ml-auto flex items-center gap-2 sm:gap-3">
          <div role="radiogroup" :aria-label="t('lang.label')" class="inline-flex items-center gap-1 rounded-full border border-line bg-surface p-1 shadow-sm">
            <button v-for="[code, label] in langs" :key="code" type="button" role="radio" :aria-checked="getLang() === code" :aria-label="label" :title="label"
              class="flex h-8 w-11 items-center justify-center rounded-full transition-colors sm:w-14" :class="getLang() === code ? 'bg-primary' : 'hover:bg-secondary'" @click="setLang(code)">
              <span class="block h-4 w-6 overflow-hidden rounded-[3px] ring-1" :class="getLang() === code ? 'ring-white/70' : 'ring-black/10'" v-html="flags[code]"></span>
            </button>
          </div>
          <button type="button" class="btn w-10 rounded-full !px-0" :aria-label="t(theme === 'dark' ? 'theme.toLight' : 'theme.toDark')" :title="t(theme === 'dark' ? 'theme.toLight' : 'theme.toDark')" @click="toggleTheme">
            <Icon :name="theme === 'dark' ? 'sun' : 'moon'" />
          </button>
          <button type="button" class="btn rounded-full !px-1 sm:gap-2 sm:!px-2" :aria-label="t('user.menu')">
            <span class="flex h-8 w-8 items-center justify-center rounded-full bg-secondary text-sm font-bold text-primary">{{ USER_NAME[0] }}</span>
            <span class="hidden text-sm font-semibold sm:inline">{{ USER_NAME }}</span>
            <Icon name="chevronDown" :size="16" class="hidden sm:block" />
          </button>
        </div>
      </header>
      <main class="mx-auto max-w-[1400px] space-y-6 p-4 sm:p-6">
        <slot />
      </main>
    </div>
  </div>
</template>
