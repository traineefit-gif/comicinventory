<script setup>
import { api } from '@/api'
import { user } from '@/stores/session.js'
import { computed, ref, watch } from 'vue'
import { useRoute } from 'vue-router'
import { t } from '@/i18n'
import { theme, toggleTheme } from '@/stores/theme.js'
import Icon from '@/components/Icon.vue'
import NavMenu from '@/layouts/NavMenu.vue'
import LangMenu from '@/components/LangMenu.vue'
import IdleScreen from '@/components/IdleScreen.vue'

const route = useRoute()
const name = computed(() => user.value?.name || '')
const loggingOut = ref(false)
const logoutError = ref(false)
async function logout() {
  if (loggingOut.value) return
  loggingOut.value = true
  logoutError.value = false
  try { await api.logout() } catch { logoutError.value = true } finally { loggingOut.value = false }
}
const drawer = ref(false)
watch(() => route.path, () => { drawer.value = false })
</script>

<template>
  <div class="min-h-screen bg-bg">
    <!-- Desktop: full sidebar · Tablet: icon rail · Mobile: drawer -->
    <aside class="fixed bottom-3 left-3 top-3 z-30 hidden w-[4.5rem] overflow-hidden rounded-2xl border border-line/60 bg-surface shadow-[var(--shadow-card)] md:block lg:w-[15rem]">
      <div class="hidden h-full lg:block"><NavMenu :operator="name" :job-title="user.jobTitle" :role="user.role" :logging-out="loggingOut" :logout-error="logoutError" @logout="logout" /></div>
      <div class="h-full lg:hidden"><NavMenu collapsed :operator="name" :job-title="user.jobTitle" :role="user.role" :logging-out="loggingOut" :logout-error="logoutError" @logout="logout" /></div>
    </aside>

    <Transition name="drawer">
    <div v-if="drawer" class="drawer fixed inset-0 z-40 md:!hidden">
      <div class="absolute inset-0 bg-ink/40" @click="drawer = false"></div>
      <aside class="relative h-full w-64 max-w-[85%] bg-surface shadow-xl">
        <button type="button" class="btn absolute right-3 top-3 w-9 !px-0" :aria-label="t('nav.close')" @click="drawer = false"><Icon name="close" /></button>
        <NavMenu :operator="name" :job-title="user.jobTitle" :role="user.role" :logging-out="loggingOut" :logout-error="logoutError" @logout="logout" />
      </aside>
    </div>
    </Transition>

    <div class="md:pl-[5.25rem] lg:pl-[16.25rem]">
      <header class="mx-auto flex max-w-[1480px] flex-wrap items-center gap-2.5 px-4 pt-3 sm:px-5">
        <button type="button" class="btn menu-btn w-9 !px-0 md:hidden" :aria-label="t('nav.open')" @click="drawer = true"><Icon name="menu" /></button>
        <div class="ml-auto flex items-center gap-2 sm:gap-3">
          <LangMenu />
          <button type="button" class="btn w-9 rounded-full !px-0" :aria-label="t(theme === 'dark' ? 'theme.toLight' : 'theme.toDark')" :title="t(theme === 'dark' ? 'theme.toLight' : 'theme.toDark')" @click="toggleTheme">
            <Icon :name="theme === 'dark' ? 'sun' : 'moon'" />
          </button>
        </div>
      </header>
      <main class="mx-auto max-w-[1480px] space-y-4 px-4 pb-5 pt-3 sm:px-5">
        <slot />
      </main>
    </div>
    <IdleScreen :name="name" />
  </div>
</template>
