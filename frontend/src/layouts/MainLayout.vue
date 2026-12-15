<script setup>
import { api } from '@/api'
import { user } from '@/stores/session.js'
import { computed, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { flags } from '@/utils/icons.js'
import { getLang, setLang, t } from '@/i18n'
import { search } from '@/stores/search.js'
import { scanTarget } from '@/stores/scan.js'
import { ISBN_RE, normIsbn } from '@/utils/bookCode.js'
import CameraScanner from '@/components/CameraScanner.vue'
import { theme, toggleTheme } from '@/stores/theme.js'
import Icon from '@/components/Icon.vue'
import NavMenu from '@/layouts/NavMenu.vue'

const route = useRoute()
const router = useRouter()
const name = computed(() => user.value?.name || '')
const loggingOut = ref(false)
const logoutError = ref(false)
async function logout() {
  if (loggingOut.value) return
  loggingOut.value = true
  logoutError.value = false
  try { await api.logout() } catch { logoutError.value = true } finally { loggingOut.value = false }
}
const langs = [['en', 'English'], ['ja', '日本語'], ['th', 'ภาษาไทย']]
const drawer = ref(false)
const camera = ref(false)
function detected(value) {
  camera.value = false
  if (scanTarget.value) {
    scanTarget.value.onDetect(value)
    return
  }
  const code = value.trim()
  const isbn = normIsbn(code)
  if (ISBN_RE.test(isbn)) {
    search.value = isbn
    router.push('/books')
  } else {
    search.value = code
    if (route.path === '/reports' || route.path === '/') router.push('/books')
  }
}

// the box keeps what was typed; the shared search term is trimmed
const raw = ref(search.value)
watch(raw, (v) => { search.value = v.trim() })
watch(search, (v) => { if (v !== raw.value.trim()) raw.value = v }) // cleared or set by a page (e.g. a scanned code)
watch(() => route.path, () => { drawer.value = false; camera.value = false })
function submitSearch() {
  search.value = raw.value.trim()
  if (!search.value) return
  if (route.path === '/') document.getElementById('books-heading')?.scrollIntoView({ block: 'start' })
  else if (route.path === '/reports') router.push('/books')
}
</script>

<template>
  <div class="min-h-screen bg-bg">
    <!-- Desktop: full sidebar · Tablet: icon rail · Mobile: drawer -->
    <aside class="fixed bottom-3 left-3 top-3 z-30 hidden w-[4.5rem] overflow-hidden rounded-2xl border border-line/60 bg-surface shadow-[var(--shadow-card)] md:block lg:w-56">
      <div class="hidden h-full lg:block"><NavMenu :operator="name" :job-title="user.jobTitle" :logging-out="loggingOut" :logout-error="logoutError" @logout="logout" /></div>
      <div class="h-full lg:hidden"><NavMenu collapsed :operator="name" :job-title="user.jobTitle" :logging-out="loggingOut" :logout-error="logoutError" @logout="logout" /></div>
    </aside>

    <div v-if="drawer" class="drawer fixed inset-0 z-40 md:!hidden">
      <div class="absolute inset-0 bg-ink/40" @click="drawer = false"></div>
      <aside class="relative h-full w-72 max-w-[85%] bg-surface shadow-xl">
        <button type="button" class="btn absolute right-3 top-4 w-10 !px-0" :aria-label="t('nav.close')" @click="drawer = false"><Icon name="close" /></button>
        <NavMenu :operator="name" :job-title="user.jobTitle" :logging-out="loggingOut" :logout-error="logoutError" @logout="logout" />
      </aside>
    </div>

    <div class="md:pl-[5.25rem] lg:pl-60">
      <header class="mx-auto flex max-w-[1480px] flex-wrap items-center gap-2.5 px-4 pt-3 sm:px-5">
        <button type="button" class="btn menu-btn w-10 !px-0 md:hidden" :aria-label="t('nav.open')" @click="drawer = true"><Icon name="menu" /></button>
        <form role="search" class="order-3 flex w-full min-w-0 items-center gap-2 sm:order-none sm:w-auto sm:max-w-xl sm:flex-1" @submit.prevent="submitSearch">
          <div class="relative min-w-0 flex-1">
            <span class="pointer-events-none absolute left-4 top-1/2 -translate-y-1/2 text-muted"><Icon name="search" /></span>
            <input id="search" v-model="raw" type="search" :aria-label="t('search.label')" :placeholder="t(route.path === '/' ? 'dash.search' : 'search.placeholder')"
              class="h-10 w-full rounded-xl border border-line bg-surface pl-11 pr-3 text-sm shadow-sm placeholder:text-muted focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary/30">
          </div>
          <button type="submit" class="btn btn-primary !min-h-10 shrink-0 gap-1.5 !px-3" :aria-label="t('nav.search')">
            <Icon name="search" :size="17" /><span class="hidden sm:inline">{{ t('nav.search') }}</span>
          </button>
          <button type="button" class="btn !min-h-10 shrink-0 gap-2 !px-3 text-primary" :aria-label="t('cam.btn')" :title="t('cam.btn')" @click="camera = true">
            <Icon name="camera" :size="18" /><span class="hidden text-sm sm:inline">{{ t('cam.short') }}</span>
          </button>
        </form>
        <div class="ml-auto flex items-center gap-2 sm:gap-3">
          <div class="relative inline-flex items-center rounded-xl border border-line bg-surface shadow-sm">
            <span aria-hidden="true" class="pointer-events-none absolute left-2.5 block h-3.5 w-5 overflow-hidden rounded-sm" v-html="flags[getLang()]"></span>
            <select :value="getLang()" :aria-label="t('lang.label')" class="h-10 appearance-none rounded-xl bg-transparent pl-9 pr-7 text-sm font-medium focus-visible:ring-2 focus-visible:ring-primary" @change="setLang($event.target.value)">
              <option v-for="[code, label] in langs" :key="code" :value="code" class="bg-surface">{{ label }}</option>
            </select>
            <Icon name="chevronDown" :size="14" class="pointer-events-none absolute right-2" />
          </div>
          <button type="button" class="btn w-10 rounded-full !px-0" :aria-label="t(theme === 'dark' ? 'theme.toLight' : 'theme.toDark')" :title="t(theme === 'dark' ? 'theme.toLight' : 'theme.toDark')" @click="toggleTheme">
            <Icon :name="theme === 'dark' ? 'sun' : 'moon'" />
          </button>
        </div>
      </header>
      <CameraScanner v-if="camera" :mode="scanTarget?.books ? 'book' : 'barcode'" @close="camera = false" @detect="detected" />
      <main class="mx-auto max-w-[1480px] space-y-4 px-4 pb-5 pt-3 sm:px-5">
        <slot />
      </main>
    </div>
  </div>
</template>
