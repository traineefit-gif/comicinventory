<script setup>
import { ref } from 'vue'
import { t } from '@/i18n'
import CameraScanner from '@/components/CameraScanner.vue'
import Icon from '@/components/Icon.vue'

// Start card of the receive / issue pages: a big "start scanning" camera button, or an ISBN typed by hand.
const emit = defineEmits(['code'])
const cameraOpen = ref(false)
const typed = ref('')
function onCamera(code) { cameraOpen.value = false; emit('code', code) }
function checkTyped() { const v = typed.value.trim(); if (!v) return; emit('code', v); typed.value = '' }
</script>

<template>
  <section class="card grid items-center gap-4 p-4 md:grid-cols-[minmax(0,1fr)_auto_minmax(0,1.15fr)] md:gap-0 md:p-5">
    <button type="button" class="scan-cta group relative flex min-h-28 flex-col items-center justify-center gap-1.5 rounded-2xl px-6 py-5 text-white md:mr-5" @click="cameraOpen = true">
      <span aria-hidden="true" class="scan-corner left-3 top-3 border-l-2 border-t-2"></span><span aria-hidden="true" class="scan-corner right-3 top-3 border-r-2 border-t-2"></span>
      <span aria-hidden="true" class="scan-corner bottom-3 left-3 border-b-2 border-l-2"></span><span aria-hidden="true" class="scan-corner bottom-3 right-3 border-b-2 border-r-2"></span>
      <span class="flex items-center gap-3 text-2xl font-bold"><Icon name="camera" :size="32" />{{ t('rc.startScan') }}</span>
      <span class="text-sm text-white/85">{{ t('rc.startScanSub') }}</span>
    </button>
    <div class="flex items-center gap-3 md:h-full md:flex-col md:gap-0" aria-hidden="true">
      <span class="h-px flex-1 bg-line md:h-auto md:w-px"></span>
      <span class="grid h-11 w-11 place-items-center rounded-full bg-secondary/70 text-sm font-bold text-primary">{{ t('rc.or') }}</span>
      <span class="h-px flex-1 bg-line md:h-auto md:w-px"></span>
    </div>
    <form class="min-w-0 md:pl-5" @submit.prevent="checkTyped">
      <label for="scan-start-typed" class="flex items-center gap-2.5 text-base font-bold"><Icon name="keyboard" :size="22" class="text-primary" />{{ t('rc.typeIsbn') }}</label>
      <div class="mt-3 flex gap-2.5">
        <input id="scan-start-typed" v-model="typed" inputmode="numeric" maxlength="20" autocomplete="off" :placeholder="t('rc.typeIsbnPh')" class="h-12 min-w-0 flex-1 rounded-xl border border-line bg-surface px-4 text-sm focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary/30">
        <button type="submit" class="btn btn-primary !min-h-12 gap-2 !rounded-xl !px-5"><Icon name="search" :size="18" />{{ t('rc.check') }}</button>
      </div>
    </form>
  </section>
  <CameraScanner v-if="cameraOpen" mode="book" @detect="onCamera" @close="cameraOpen = false" />
</template>

<style scoped>
.scan-cta { background: linear-gradient(135deg, var(--color-primary), color-mix(in srgb, var(--color-primary) 70%, #60a5fa)); box-shadow: 0 10px 24px color-mix(in srgb, var(--color-primary) 30%, transparent); transition: transform .15s, box-shadow .15s; }
.scan-cta:hover { transform: translateY(-1px); box-shadow: 0 14px 30px color-mix(in srgb, var(--color-primary) 38%, transparent); }
.scan-corner { position: absolute; width: 1.25rem; height: 1.25rem; border-color: rgb(255 255 255 / 80%); border-radius: 3px; }
</style>
