<script setup>
import { onMounted, shallowRef } from 'vue'
import { getLang } from '@/i18n'

const props = defineProps({ clientId: { type: String, required: true }, nonce: { type: String, required: true } })
const emit = defineEmits(['credential', 'unavailable'])
const button = shallowRef(null)

function loadGoogle() {
  if (window.google?.accounts?.id) return Promise.resolve()
  return new Promise((resolve, reject) => {
    const script = document.createElement('script')
    script.src = 'https://accounts.google.com/gsi/client'
    script.async = true
    script.onload = resolve
    script.onerror = () => {
      script.remove()
      reject(new Error('Google Sign-In unavailable'))
    }
    document.head.append(script)
  })
}

onMounted(async () => {
  try {
    await loadGoogle()
    if (!button.value) return
    const google = window.google.accounts.id
    google.initialize({
      client_id: props.clientId,
      nonce: props.nonce,
      use_fedcm_for_button: true,
      callback: ({ credential }) => { if (button.value) emit('credential', credential) },
    })
    google.renderButton(button.value, { theme: 'outline', size: 'large', text: 'signin_with', locale: getLang() })
  } catch {
    if (button.value) emit('unavailable')
  }
})
</script>

<template>
  <div ref="button" class="flex min-h-10 justify-center" />
</template>
