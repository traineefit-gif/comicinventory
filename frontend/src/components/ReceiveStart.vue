<script setup>
import { nextTick, ref } from 'vue'
import { search } from '@/stores/search.js'
import CameraScanner from '@/components/CameraScanner.vue'
import Icon from '@/components/Icon.vue'

// Start screen of the receive / issue pages: scan / type a barcode (left) and, when `find` is given, a second card (right).
// A barcode is emitted as `code`; the search box writes the shared search store, which the page lists results for.
const props = defineProps({
  scan: { type: Object, required: true }, // { badge, title, icon, placeholder, button, check, cameraMode }
  find: { type: Object, default: null }, // { badge, title, icon, button, placeholder, search?, add? } search: false = the button emits `find` instead of opening a search box; add = label of a second button that emits `add`
})
const emit = defineEmits(['code', 'find', 'add'])
const typed = ref('')
const cameraOpen = ref(false)
const searchOpen = ref(false)
const searchInput = ref(null)
function submitTyped() { const v = typed.value.trim(); if (!v) return; emit('code', v); typed.value = '' }
function onCamera(code) { cameraOpen.value = false; emit('code', code) }
async function openSearch() {
  if (props.find.search === false) return emit('find')
  searchOpen.value = true
  await nextTick()
  searchInput.value?.focus()
}
</script>

<template>
  <div class="grid gap-4" :class="props.find ? 'md:grid-cols-2' : ''">
    <section class="card flex flex-col gap-4 p-5" :class="props.find ? 'min-h-64' : ''">
      <span class="self-start rounded-full bg-primary px-3.5 py-1 text-sm font-bold text-white">{{ props.scan.badge }}</span>
      <h2 class="flex items-center gap-4 text-xl font-bold"><Icon :name="props.scan.icon" :size="56" :sw="2.2" class="shrink-0 text-primary" />{{ props.scan.title }}</h2>
      <form class="mt-auto space-y-3" @submit.prevent="submitTyped">
        <div class="flex gap-2">
          <label class="flex h-11 min-w-0 flex-1 items-center overflow-hidden rounded-xl border border-line bg-surface focus-within:border-primary focus-within:ring-2 focus-within:ring-primary/30">
            <span class="grid h-full w-11 shrink-0 place-items-center border-r border-line text-ink/70"><Icon name="barcode" :size="18" /></span>
            <input v-model="typed" inputmode="numeric" maxlength="20" autocomplete="off" :aria-label="props.scan.placeholder" :placeholder="props.scan.placeholder" class="h-full min-w-0 flex-1 bg-transparent px-3 text-sm focus:outline-none">
          </label>
          <button type="submit" class="btn !min-h-11 w-12 !px-0" :aria-label="props.scan.check"><Icon name="search" :size="18" /></button>
        </div>
        <button type="button" class="btn btn-primary w-full gap-2" @click="cameraOpen = true"><Icon name="camera" :size="18" />{{ props.scan.button }}</button>
      </form>
    </section>
    <section v-if="props.find" class="card flex min-h-64 flex-col gap-4 p-5">
      <span class="self-start rounded-full bg-success px-3.5 py-1 text-sm font-bold text-white">{{ props.find.badge }}</span>
      <h2 class="flex items-center gap-4 text-xl font-bold"><Icon :name="props.find.icon" :size="56" :sw="2.2" class="shrink-0 text-success" />{{ props.find.title }}</h2>
      <div class="mt-auto space-y-3">
        <input v-if="searchOpen" ref="searchInput" v-model="search" type="search" autocomplete="off" :aria-label="props.find.placeholder" :placeholder="props.find.placeholder"
          class="h-11 w-full rounded-xl border border-line bg-surface px-3 text-sm font-medium focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary/30">
        <button v-else type="button" class="btn w-full gap-2 !border-success/30 !bg-success/10 !text-success hover:!bg-success/15" @click="openSearch"><Icon name="search" :size="18" />{{ props.find.button }}</button>
        <button v-if="props.find.add" type="button" class="btn w-full gap-2 !border-success !bg-success !text-white hover:!brightness-95" @click="emit('add')"><Icon name="plus" :size="18" :sw="2.5" />{{ props.find.add }}</button>
      </div>
    </section>
  </div>
  <CameraScanner v-if="cameraOpen" :mode="props.scan.cameraMode ?? 'barcode'" @detect="onCamera" @close="cameraOpen = false" />
</template>
