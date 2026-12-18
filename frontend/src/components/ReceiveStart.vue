<script setup>
import { nextTick, ref } from 'vue'
import { search } from '@/stores/search.js'
import CameraScanner from '@/components/CameraScanner.vue'
import Icon from '@/components/Icon.vue'

// Start screen of the receive / issue pages: scan / type a barcode (left) and, when `find` is given, a second card (right).
// A barcode is emitted as `code`; the search box writes the shared search store, which the page lists results for.
const props = defineProps({
  scan: { type: Object, required: true }, // { badge, title, icon, placeholder, button, check, cameraMode }
  find: { type: Object, default: null }, // { badge, title, icon, button, placeholder, search?, add? } search: false = the button emits `find` instead of opening a search box; add = label of a second button that emits `add`; photo = label of a photo search that emits `photo` with the image
})
const emit = defineEmits(['code', 'find', 'add', 'photo'])
const typed = ref('')
const cameraOpen = ref(false)
const searchOpen = ref(false)
const searchInput = ref(null)
const photoCamera = ref(false)
const photoFile = ref(null)
function onPhoto(file) { photoCamera.value = false; if (file) emit('photo', file) }
function pickPhoto(event) { const file = event.target.files?.[0]; event.target.value = ''; onPhoto(file) }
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
  <div class="grid gap-3" :class="props.find ? 'md:grid-cols-2' : ''">
    <section class="card flex flex-col gap-3 p-4">
      <div class="flex items-center gap-2.5">
        <span class="grid size-9 shrink-0 place-items-center rounded-lg bg-primary/10 text-primary"><Icon :name="props.scan.icon" :size="20" /></span>
        <h2 class="min-w-0 flex-1 truncate text-base font-semibold">{{ props.scan.title }}</h2>
        <span class="shrink-0 rounded-full bg-primary px-2 py-1 text-xs font-semibold leading-none text-white">{{ props.scan.badge }}</span>
      </div>
      <form class="mt-auto space-y-2" @submit.prevent="submitTyped">
        <div class="flex gap-2">
          <label class="flex h-10 min-w-0 flex-1 items-center overflow-hidden rounded-xl border border-line bg-surface focus-within:border-primary focus-within:ring-2 focus-within:ring-primary/30">
            <span class="grid h-full w-10 shrink-0 place-items-center border-r border-line text-ink/70"><Icon name="barcode" :size="18" /></span>
            <input v-model="typed" inputmode="numeric" maxlength="20" autocomplete="off" :aria-label="props.scan.placeholder" :placeholder="props.scan.placeholder" class="h-full min-w-0 flex-1 bg-transparent px-3 text-sm focus:outline-none">
          </label>
          <button type="submit" class="btn !min-h-10 w-10 !px-0" :aria-label="props.scan.check"><Icon name="search" :size="18" /></button>
        </div>
        <button type="button" class="btn btn-primary w-full gap-2" @click="cameraOpen = true"><Icon name="camera" :size="18" />{{ props.scan.button }}</button>
      </form>
    </section>
    <section v-if="props.find" class="card flex flex-col gap-3 p-4">
      <div class="flex items-center gap-2.5">
        <span class="grid size-9 shrink-0 place-items-center rounded-lg bg-success/10 text-success"><Icon :name="props.find.icon" :size="20" /></span>
        <h2 class="min-w-0 flex-1 truncate text-base font-semibold">{{ props.find.title }}</h2>
        <span class="shrink-0 rounded-full bg-success px-2 py-1 text-xs font-semibold leading-none text-white">{{ props.find.badge }}</span>
      </div>
      <div class="mt-auto space-y-2">
        <input v-if="searchOpen" ref="searchInput" v-model="search" type="search" autocomplete="off" :aria-label="props.find.placeholder" :placeholder="props.find.placeholder"
          class="h-10 w-full rounded-xl border border-line bg-surface px-3 text-sm font-medium focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary/30">
        <button v-else type="button" class="btn w-full gap-2 !border-success/30 !bg-success/10 !text-success hover:!bg-success/15" @click="openSearch"><Icon name="search" :size="18" />{{ props.find.button }}</button>
        <div v-if="props.find.photo" class="grid grid-cols-2 gap-2">
          <button type="button" class="btn gap-2" :disabled="props.find.photoBusy" @click="photoCamera = true"><Icon name="camera" :size="18" />{{ props.find.photo }}</button>
          <button type="button" class="btn gap-2" :disabled="props.find.photoBusy" @click="photoFile?.click()"><Icon name="upload" :size="18" />{{ props.find.photoUpload }}</button>
          <input ref="photoFile" type="file" accept="image/*" class="hidden" @change="pickPhoto">
        </div>
        <button v-if="props.find.add" type="button" class="btn w-full gap-2 !border-success !bg-success !text-white hover:!brightness-95" @click="emit('add')"><Icon name="plus" :size="18" :sw="2.5" />{{ props.find.add }}</button>
      </div>
    </section>
  </div>
  <CameraScanner v-if="photoCamera" mode="photo" @photo="onPhoto" @close="photoCamera = false" />
  <CameraScanner v-if="cameraOpen" :mode="props.scan.cameraMode ?? 'barcode'" @detect="onCamera" @close="cameraOpen = false" />
</template>
