<script setup>
import { ref } from 'vue'
import { t } from '@/i18n'
import Modal from '@/components/Modal.vue'

// onConfirm may throw to show an error and keep the dialog open. tone 'primary' is for actions that are not destructive.
// The default slot goes under the body (e.g. a choice the action needs).
const props = defineProps({ title: String, body: String, confirmLabel: String, onConfirm: Function, errorText: String, tone: { type: String, default: 'danger' } })
const emit = defineEmits(['close'])
const busy = ref(false)
const failed = ref(false)

async function ok() {
  busy.value = true
  failed.value = false
  try { await props.onConfirm(); emit('close') } catch { failed.value = true } finally { busy.value = false }
}
</script>

<template>
  <Modal role="alertdialog" :locked="busy" @close="emit('close')">
    <div class="p-5">
      <h2 id="dlg-title" class="text-lg font-bold">{{ title }}</h2>
      <p class="mt-2 text-sm text-ink/80">{{ body }}</p>
      <slot />
      <p v-if="failed" role="alert" class="mt-3 text-sm font-medium text-danger">{{ errorText || t('state.deleteError') }}</p>
      <div class="mt-6 flex justify-end gap-2">
        <button type="button" class="btn" data-autofocus :disabled="busy" @click="emit('close')">{{ t('action.cancel') }}</button>
        <button type="button" class="btn" :class="tone === 'primary' ? 'btn-primary' : 'btn-danger'" :disabled="busy" @click="ok">{{ confirmLabel }}</button>
      </div>
    </div>
  </Modal>
</template>
