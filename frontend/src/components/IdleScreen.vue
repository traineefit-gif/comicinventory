<script setup>
// Screen saver: after IDLE_MS with no mouse, keyboard, touch or scroll, a full-screen clock covers the page.
// Any key or tap brings the page back as it was; that first key or tap does nothing else.
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { getLang, t } from '@/i18n'
import { logo } from '@/utils/icons.js'
import { awakeHolds } from '@/stores/idle.js'

const props = defineProps({ name: { type: String, default: '' } })
const IDLE_MS = 5 * 60 * 1000
const ACTIVITY = ['pointerdown', 'pointermove', 'keydown', 'wheel', 'touchstart', 'scroll']
const LOCALES = { th: 'th-TH', en: 'en-GB', ja: 'ja-JP' }

const idle = ref(false)
const now = ref(new Date())
const root = ref(null)
let idleTimer
let clockTimer
let lastActivity = 0

function arm() {
  clearTimeout(idleTimer)
  idleTimer = setTimeout(() => { if (awakeHolds.value) arm(); else show() }, IDLE_MS)
}
function onActivity() {
  if (idle.value) return
  const ms = Date.now()
  if (ms - lastActivity < 1000) return // mouse moves fire many times a second; re-arming once a second is enough
  lastActivity = ms
  arm()
}
function show() {
  now.value = new Date()
  idle.value = true
  clockTimer = setInterval(() => { now.value = new Date() }, 1000)
  nextTick(() => root.value?.focus())
}
function wake(event) {
  event?.preventDefault()
  event?.stopPropagation()
  clearInterval(clockTimer)
  idle.value = false
  lastActivity = Date.now()
  arm()
}
// keys pressed while the clock shows only wake the page (a barcode scanner's digits must not land in a field underneath)
function onKey(event) { if (idle.value) wake(event) }

watch(awakeHolds, (n) => { if (n) arm() })
onMounted(() => {
  for (const type of ACTIVITY) window.addEventListener(type, onActivity, { passive: true, capture: true })
  window.addEventListener('keydown', onKey, { capture: true })
  arm()
})
onBeforeUnmount(() => {
  for (const type of ACTIVITY) window.removeEventListener(type, onActivity, { capture: true })
  window.removeEventListener('keydown', onKey, { capture: true })
  clearTimeout(idleTimer)
  clearInterval(clockTimer)
})

const locale = computed(() => LOCALES[getLang()] ?? 'th-TH')
const time = computed(() => now.value.toLocaleTimeString(locale.value, { hour: '2-digit', minute: '2-digit', hour12: false }))
const seconds = computed(() => String(now.value.getSeconds()).padStart(2, '0'))
const date = computed(() => now.value.toLocaleDateString(locale.value, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }))
</script>

<template>
  <Teleport to="body">
    <Transition name="idle-fade">
      <div v-if="idle" ref="root" class="idle-screen fixed inset-0 z-[100] flex cursor-pointer select-none flex-col items-center justify-center p-6 text-white outline-none"
        role="dialog" aria-modal="true" :aria-label="t('idle.title')" tabindex="-1" @click.stop.prevent="wake">
        <div class="idle-drift flex flex-col items-center gap-4 text-center">
          <div class="idle-logo" v-html="logo(false)"></div>
          <p class="font-bold tabular-nums leading-none tracking-tight" :style="{ fontSize: 'clamp(4.5rem, 18vw, 11rem)' }">
            {{ time }}<span class="ml-2 align-top text-[0.28em] font-semibold text-white/55">{{ seconds }}</span>
          </p>
          <p class="text-lg font-medium text-white/80 sm:text-2xl">{{ date }}</p>
          <p v-if="props.name" class="mt-2 rounded-full bg-white/10 px-4 py-1.5 text-sm text-white/80">{{ t('idle.signedIn', { name: props.name }) }}</p>
        </div>
        <p class="idle-hint absolute bottom-[max(2rem,env(safe-area-inset-bottom))] left-0 right-0 text-center text-sm text-white/60">{{ t('idle.hint') }}</p>
      </div>
    </Transition>
  </Teleport>
</template>

<style scoped>
.idle-screen {
  background:
    radial-gradient(60rem 40rem at 15% 10%, rgb(59 130 246 / 0.35), transparent 60%),
    radial-gradient(50rem 35rem at 90% 90%, rgb(99 102 241 / 0.3), transparent 60%),
    #0b1220;
}
/* the logo is drawn for the light sidebar; make it white on the dark screen */
.idle-logo :deep(svg) { height: 3rem; width: auto; }
.idle-logo :deep(*) { color: #fff; }
.idle-logo { opacity: 0.9; } /* the mark keeps its colours; only the wordmark turns white */
/* the clock drifts slowly so nothing stays burnt into one spot of the screen */
.idle-drift { animation: idle-drift 60s ease-in-out infinite alternate; }
.idle-hint { animation: idle-pulse 3s ease-in-out infinite; }
@keyframes idle-drift {
  0% { transform: translate(-3vw, -3vh); }
  50% { transform: translate(3vw, 2vh); }
  100% { transform: translate(-2vw, 3vh); }
}
@keyframes idle-pulse { 50% { opacity: 0.35; } }
.idle-fade-enter-active, .idle-fade-leave-active { transition: opacity 0.6s ease; }
.idle-fade-leave-active { transition-duration: 0.2s; }
.idle-fade-enter-from, .idle-fade-leave-to { opacity: 0; }
@media (prefers-reduced-motion: reduce) {
  .idle-drift, .idle-hint { animation: none; }
  .idle-fade-enter-active, .idle-fade-leave-active { transition: none; }
}
</style>
