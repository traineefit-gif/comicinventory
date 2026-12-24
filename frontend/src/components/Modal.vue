<script setup>
import { onBeforeUnmount, onMounted, ref } from 'vue'

// Centered dialog on a dimmed backdrop. Esc or a click outside emits "close" (unless locked).
// mobileFull: on phones the dialog fills the screen as a column (the content lays itself out); from sm up it is centered.
// Keyboard: Tab stays inside the dialog, Esc closes only the topmost dialog, and focus goes back to where it was on close.
const props = defineProps({ labelledby: { type: String, default: 'dlg-title' }, role: { type: String, default: 'dialog' }, locked: Boolean, dark: Boolean, mobileFull: Boolean, width: { type: String, default: 'max-w-md' } })
const emit = defineEmits(['close'])
const root = ref(null)
const panel = ref(null)
const close = () => { if (!props.locked) emit('close') }

const FOCUSABLE = 'a[href], area[href], button:not([disabled]), input:not([disabled]):not([type="hidden"]), select:not([disabled]), textarea:not([disabled]), iframe, video[controls], [contenteditable="true"], [tabindex]:not([tabindex="-1"])'
const focusables = () => [...(panel.value?.querySelectorAll(FOCUSABLE) ?? [])].filter((el) => el.getClientRects().length && !el.closest('[inert]'))
const me = {}
const isTop = () => stack.at(-1) === me
// focus inside another modal layer of our own (a cover zoom, the idle screen) is left alone
const inOtherLayer = (el) => { const d = el?.closest?.('[aria-modal="true"]'); return !!d && d !== panel.value }

function onKey(e) {
  if (!isTop()) return
  if (e.key === 'Escape') { e.preventDefault(); close(); return }
  if (e.key !== 'Tab' || inOtherLayer(document.activeElement)) return
  const items = focusables()
  if (!items.length) { e.preventDefault(); panel.value?.focus(); return }
  const first = items[0], last = items.at(-1), inside = panel.value.contains(document.activeElement)
  if (e.shiftKey && (!inside || document.activeElement === first || document.activeElement === panel.value)) { e.preventDefault(); last.focus() }
  else if (!e.shiftKey && (!inside || document.activeElement === last)) { e.preventDefault(); first.focus() }
}
// A click elsewhere (e.g. a toast) must not leave keyboard focus behind the dialog.
function onFocusIn(e) {
  if (isTop() && panel.value && !panel.value.contains(e.target) && !inOtherLayer(e.target)) (focusables()[0] ?? panel.value).focus()
}

let opener = null
onMounted(() => {
  opener = document.activeElement
  stack.push(me)
  document.addEventListener('keydown', onKey)
  document.addEventListener('focusin', onFocusIn)
  // the marked control, else the dialog itself (focusing the first input would pop up the keyboard on phones)
  ;(root.value?.querySelector('[data-autofocus]') ?? panel.value)?.focus()
})
onBeforeUnmount(() => {
  stack.splice(stack.indexOf(me), 1)
  document.removeEventListener('keydown', onKey)
  document.removeEventListener('focusin', onFocusIn)
  // back to the button that opened the dialog, if it is still on the page
  if (opener?.isConnected && typeof opener.focus === 'function') queueMicrotask(() => opener.focus())
})
</script>

<script>
// Open dialogs, oldest first: only the last one answers the keyboard.
const stack = []
</script>

<template>
  <Teleport to="body">
    <div ref="root" class="modal-root fixed inset-0 z-50 flex items-center justify-center" :class="[dark ? 'bg-black/80' : 'bg-ink/40', mobileFull ? 'sm:p-4' : 'p-4']" @mousedown.self="close">
      <div ref="panel" :role="role" aria-modal="true" :aria-labelledby="labelledby" tabindex="-1" class="card max-h-full w-full focus:outline-none" :class="[width, mobileFull ? 'max-sm:flex max-sm:h-full max-sm:flex-col max-sm:!rounded-none max-sm:!border-0 sm:overflow-y-auto' : 'overflow-y-auto']">
        <slot />
      </div>
    </div>
  </Teleport>
</template>
