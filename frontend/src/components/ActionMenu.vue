<script setup>
import { user } from '@/stores/session.js'
import { ref, watch } from 'vue'
import { t } from '@/i18n'
import Icon from '@/components/Icon.vue'

// "..." button with a delete entry, for admins only unless forStaff (books and cards may be deleted by any staff member)
defineProps({ forStaff: Boolean })
defineEmits(['delete'])
const open = ref(false)
const root = ref(null)
const onDown = (e) => { if (!root.value?.contains(e.target)) open.value = false }
const onKey = (e) => { if (e.key === 'Escape') open.value = false }
watch(open, (visible, _, onCleanup) => {
  if (!visible) return
  document.addEventListener('mousedown', onDown)
  document.addEventListener('keydown', onKey)
  onCleanup(() => {
    document.removeEventListener('mousedown', onDown)
    document.removeEventListener('keydown', onKey)
  })
})
watch(() => user.value?.role, () => { open.value = false })
</script>

<template>
  <div v-if="user && (forStaff || user.role === 'admin')" ref="root" class="relative">
    <button type="button" :aria-label="t('book.menu')" aria-haspopup="menu" :aria-expanded="open" class="flex h-9 w-9 items-center justify-center rounded-full text-ink/70 transition-colors hover:bg-secondary" @click="open = !open">
      <Icon name="dots" />
    </button>
    <Transition name="pop">
    <div v-if="open" role="menu" class="card absolute bottom-full right-0 z-20 mb-1 w-44 origin-bottom-right p-1 ring-1 ring-line">
      <button type="button" role="menuitem" class="flex min-h-10 w-full items-center gap-2 rounded-lg px-3 text-sm font-medium text-danger hover:bg-danger-soft" @click="open = false; $emit('delete')">
        <Icon name="trash" :size="16" />{{ t('action.delete') }}
      </button>
    </div>
    </Transition>
  </div>
</template>
