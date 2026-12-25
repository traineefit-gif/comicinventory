<script setup>
import { computed, onMounted, onUnmounted, ref, watch } from 'vue'
import { useRouter } from 'vue-router'
import MainLayout from '@/layouts/MainLayout.vue'
import GoogleSignIn from '@/components/GoogleSignIn.vue'
import { api } from '@/api'
import { clearSession, sessionChannel, user } from '@/stores/session.js'
import { t } from '@/i18n'

const key = ref('')
const busy = ref(false)
const error = ref('')
const config = ref(null)
const retryGoogle = computed(() => ['auth.googleUnavailable', 'auth.googleInvalid', 'state.errorBody'].includes(error.value))
let pendingCheck

async function checkSession() {
  if (busy.value) return
  busy.value = true
  error.value = ''
  config.value = null
  try {
    user.value = await api.session()
    if (!user.value) config.value = await api.sessionConfig()
  } catch (e) {
    error.value = e.status === 429 ? 'auth.limit' : 'state.errorBody'
  } finally {
    busy.value = false
  }
}

function checkProtectedPage() {
  const currentUser = user.value
  if (!currentUser) return
  if (pendingCheck?.user === currentUser) return pendingCheck.result
  const check = { user: currentUser }
  check.result = api.session().then(confirmed => {
    if (user.value !== currentUser) return
    if (!confirmed) clearSession()
    else if (confirmed.name !== currentUser.name || confirmed.jobTitle !== currentUser.jobTitle || confirmed.role !== currentUser.role) user.value = confirmed
  }).catch(() => {
    if (user.value === currentUser) clearSession()
  }).finally(() => {
    if (pendingCheck === check) pendingCheck = undefined
  })
  pendingCheck = check
  return check.result
}

function checkVisiblePage() {
  if (document.visibilityState === 'visible') checkProtectedPage()
}

function onSessionMessage(event) {
  if (event.data === 'logout') clearSession()
}

async function authenticate(credential) {
  if (busy.value) return
  busy.value = true
  error.value = ''
  const google = Boolean(config.value.googleClientId)
  try {
    user.value = await (google ? api.loginWithGoogle(credential) : api.login(key.value.trim()))
  } catch (e) {
    if (e.status === 403 && google) error.value = 'auth.staffDenied'
    else if (e.status === 401) error.value = google ? 'auth.googleInvalid' : 'auth.invalid'
    else error.value = e.status === 429 ? 'auth.limit' : 'state.errorBody'
  } finally {
    key.value = ''
    busy.value = false
  }
}
watch(user, value => { if (!value) checkSession() }, { immediate: true })
const removeGuard = useRouter().beforeEach(checkProtectedPage)
onMounted(() => {
  document.addEventListener('visibilitychange', checkVisiblePage)
  window.addEventListener('pageshow', checkVisiblePage)
  sessionChannel?.addEventListener('message', onSessionMessage)
})
onUnmounted(() => {
  removeGuard()
  document.removeEventListener('visibilitychange', checkVisiblePage)
  window.removeEventListener('pageshow', checkVisiblePage)
  sessionChannel?.removeEventListener('message', onSessionMessage)
})
</script>

<template>
  <MainLayout v-if="user">
    <!-- only the page content transitions; the old page leaves at once so nothing waits (out-in avoids overlap) -->
    <RouterView v-slot="{ Component, route }">
      <Transition name="page" mode="out-in">
        <div :key="route.path" class="space-y-4"><component :is="Component" /></div>
      </Transition>
    </RouterView>
  </MainLayout>
  <main v-else class="grid min-h-screen place-items-center p-4">
    <section class="card w-full max-w-sm space-y-4 p-5">
      <h1 class="text-xl font-bold text-primary">Comic Inventory</h1>
      <p v-if="error" role="alert" class="text-sm text-danger">{{ t(error) }}</p>
      <template v-if="config?.googleClientId">
        <p class="text-sm text-muted">{{ t('auth.staffGoogle') }}</p>
        <GoogleSignIn v-if="!retryGoogle"
          :client-id="config.googleClientId" :nonce="config.nonce"
          @credential="authenticate" @unavailable="error = 'auth.googleUnavailable'" />
        <p v-if="busy" role="status" class="text-center text-sm text-muted">{{ t('state.loading') }}</p>
        <button v-else-if="retryGoogle"
          type="button" class="btn btn-primary w-full" @click="checkSession">{{ t('auth.retry') }}</button>
      </template>
      <form v-else-if="config?.keyLoginEnabled" class="space-y-4" @submit.prevent="authenticate()">
        <label class="block text-sm font-medium">{{ t('auth.key') }}
          <input v-model="key" type="password" autocomplete="current-password" required maxlength="128"
            class="mt-2 h-11 w-full rounded-xl border border-line bg-surface px-3">
        </label>
        <button class="btn btn-primary w-full" :disabled="busy" :aria-busy="busy">{{ t(busy ? 'state.loading' : 'auth.login') }}</button>
      </form>
      <p v-else-if="busy" role="status" class="text-sm text-muted">{{ t('state.loading') }}</p>
      <p v-else-if="config" role="status" class="text-sm text-muted">{{ t('auth.setupRequired') }}</p>
      <button v-else type="button" class="btn btn-primary w-full" @click="checkSession">{{ t('auth.retry') }}</button>
    </section>
  </main>
</template>
