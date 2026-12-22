<script setup>
import { onBeforeUnmount, onMounted, ref } from 'vue'

// Centered dialog on a dimmed backdrop. Esc or a click outside emits "close" (unless locked).
// mobileFull: on phones the dialog fills the screen as a column (the content lays itself out); from sm up it is centered.
const props = defineProps({ labelledby: { type: String, default: 'dlg-title' }, role: { type: String, default: 'dialog' }, locked: Boolean, dark: Boolean, mobileFull: Boolean, width: { type: String, default: 'max-w-md' } })
const emit = defineEmits(['close'])
const root = ref(null)
const close = () => { if (!props.locked) emit('close') }
const onKey = (e) => { if (e.key === 'Escape') close() }
onMounted(() => {
  document.addEventListener('keydown', onKey)
  root.value?.querySelector('[data-autofocus]')?.focus()
})
onBeforeUnmount(() => document.removeEventListener('keydown', onKey))
</script>

<template>
  <Teleport to="body">
    <div ref="root" class="modal-root fixed inset-0 z-50 flex items-center justify-center" :class="[dark ? 'bg-black/80' : 'bg-ink/40', mobileFull ? 'sm:p-4' : 'p-4']" @mousedown.self="close">
      <div :role="role" aria-modal="true" :aria-labelledby="labelledby" class="card max-h-full w-full" :class="[width, mobileFull ? 'max-sm:flex max-sm:h-full max-sm:flex-col max-sm:!rounded-none max-sm:!border-0 sm:overflow-y-auto' : 'overflow-y-auto']">
        <slot />
      </div>
    </div>
  </Teleport>
</template>
