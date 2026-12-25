<script setup>
import { computed, onBeforeUnmount, onMounted, reactive, ref } from 'vue'
import { api } from '@/api'
import { t } from '@/i18n'
import { shelfUri } from '@/utils/art.js'
import { localized } from '@/utils/lang.js'
import Cover from '@/components/Cover.vue'
import Icon from '@/components/Icon.vue'
import LocationBadge from '@/components/items/LocationBadge.vue'
import Modal from '@/components/Modal.vue'

// Details of one shelf: how full it is and what is on it (books and cards).
const props = defineProps({ location: Object })
const emit = defineEmits(['close', 'changed'])
const shown = ref({ ...props.location }) // code / floor can change while the dialog is open
const data = ref(null)
const failed = ref(false)
const RING = 2 * Math.PI * 42
const capacity = computed(() => data.value?.location.capacity ?? 0)
const percent = computed(() => (capacity.value ? Math.min(100, Math.round((data.value.copies / capacity.value) * 100)) : 0))
const unit = computed(() => t(data.value?.items.length && data.value.items.every((b) => b.kind === 'card') ? 'unit.cards' : 'unit.books'))
const image = computed(() => props.location.image_url || shelfUri(shown.value.code, shown.value.status))
const label = (b) => (b.kind === 'card' ? b.title : localized(b, 'title')) + (b.volume_label ? ` · ${t('book.volume')} ${b.volume_label}` : '')

// One form edits everything about the shelf: status, building floor and capacity, saved with a single request.
// The status is in use / not in use ("empty" comes from the stock); a floor change also changes the code (B-<floor><shelf>).
const ed = reactive({ on: false, status: 'active', floor: '', capacity: '', error: '', busy: false })
const whole = (v, max) => { const n = Number(v); return Number.isInteger(n) && n >= 1 && n <= max ? n : null }
const nextCode = computed(() => {
  const m = shown.value.code.match(/^([BC])-(\d{1,2})(\d{2})$/)
  const f = whole(ed.floor, 99)
  return f && m ? `${m[1]}-${f}${m[3]}` : shown.value.code
})
function startEdit() {
  Object.assign(ed, { on: true, error: '', busy: false, status: shown.value.status === 'inactive' ? 'inactive' : 'active', floor: String(shown.value.floor ?? ''), capacity: String(capacity.value) })
}
async function saveEdit() {
  const floor = whole(ed.floor, 99), cap = whole(ed.capacity, 9999)
  if (floor == null) { ed.error = t('loc.floorInvalid'); return }
  if (cap == null) { ed.error = t('ld.capInvalid'); return }
  const body = {}
  if (floor !== shown.value.floor) body.floor = floor
  if (cap !== capacity.value) body.capacity = cap
  if (ed.status !== (shown.value.status === 'inactive' ? 'inactive' : 'active')) body.status = ed.status
  if (!Object.keys(body).length) { ed.on = false; return }
  ed.busy = true
  ed.error = ''
  try {
    const r = await api.updateLocation(props.location.id, body)
    shown.value = { ...shown.value, code: r.code, floor: r.floor, status: r.status }
    data.value.location.capacity = r.capacity
    ed.on = false
    emit('changed')
  } catch (e) { ed.error = e.status === 409 ? t('ld.codeTaken', { code: nextCode.value }) : t('form.saveError') } finally { ed.busy = false }
}

const ctrl = new AbortController()
onMounted(() => api.shelfBooks(props.location.id, 200, ctrl.signal).then((r) => { data.value = r }).catch((e) => { if (e.name !== 'AbortError') failed.value = true }))
onBeforeUnmount(() => ctrl.abort())
</script>

<template>
  <Modal width="max-w-2xl" @close="emit('close')">
    <div class="space-y-5 p-5">
      <div class="flex flex-wrap items-center gap-4">
        <img :src="image" :alt="shown.code" class="aspect-[5/3] w-40 rounded-xl bg-secondary object-cover">
        <div class="min-w-0 flex-1 space-y-2">
          <h2 id="dlg-title" class="text-xl font-bold">{{ shown.code }}</h2>
          <p class="flex items-center gap-1.5 text-sm text-ink/80"><Icon name="shelf" :size="16" />{{ t('loc.zone') }} : {{ location.zone }}<template v-if="shown.floor"> · {{ t('loc.floorLine', { n: shown.floor }) }}</template></p>
          <div class="flex flex-wrap items-center gap-2">
            <LocationBadge :status="shown.status" />
            <button v-if="data && !ed.on" type="button" class="btn !min-h-8 gap-1.5 !px-2.5 !text-xs" @click="startEdit"><Icon name="gear" :size="13" />{{ t('ld.edit') }}</button>
          </div>
        </div>
      </div>

      <form v-if="ed.on" class="space-y-3 rounded-2xl border border-line p-4" novalidate @submit.prevent="saveEdit">
        <div class="grid gap-3 sm:grid-cols-3">
          <label class="block text-xs font-medium text-ink/70">{{ t('ld.statusLabel') }}
            <select v-model="ed.status" data-autofocus class="mt-1 h-10 w-full rounded-xl border border-line bg-surface px-3 text-base font-semibold focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary/30">
              <option value="active">{{ t('loc.active') }}</option><option value="inactive">{{ t('loc.inactive') }}</option>
            </select>
          </label>
          <label class="block text-xs font-medium text-ink/70">{{ t('ld.floorLabel') }}
            <input v-model="ed.floor" type="number" min="1" max="99" inputmode="numeric" class="mt-1 h-10 w-full rounded-xl border border-line bg-surface px-3 text-base font-semibold focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary/30">
          </label>
          <label class="block text-xs font-medium text-ink/70">{{ t('ld.capLabel') }}
            <input v-model="ed.capacity" type="number" min="1" max="9999" inputmode="numeric" class="mt-1 h-10 w-full rounded-xl border border-line bg-surface px-3 text-base font-semibold focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary/30">
          </label>
        </div>
        <p class="text-xs text-ink/60">{{ t('ld.statusHint') }}</p>
        <p v-if="nextCode !== shown.code" class="text-xs text-ink/70">{{ t('ld.newCode') }} <b class="text-primary">{{ nextCode }}</b></p>
        <p v-if="ed.error" role="alert" class="text-xs font-medium text-danger">{{ ed.error }}</p>
        <div class="flex gap-2">
          <button type="submit" class="btn btn-primary !min-h-9 !px-3 !text-[13px]" :disabled="ed.busy">{{ t('form.save') }}</button>
          <button type="button" class="btn !min-h-9 !px-3 !text-[13px]" :disabled="ed.busy" @click="ed.on = false">{{ t('action.cancel') }}</button>
        </div>
      </form>

      <div v-if="!data && !failed" role="status" class="grid gap-3 sm:grid-cols-3"><div class="skeleton h-24"></div><div class="skeleton h-24"></div><div class="skeleton h-24"></div></div>
      <p v-else-if="failed" role="alert" class="text-sm font-medium text-danger">{{ t('state.errorBody') }}</p>
      <template v-else>
        <div class="grid items-center gap-3 sm:grid-cols-[1fr_auto]">
          <div class="rounded-2xl border border-line p-4">
            <p class="flex items-center gap-2 text-sm text-ink/70"><Icon name="layers" :size="18" class="text-primary" />{{ t('ld.fits') }}</p>
            <p class="mt-1 text-3xl font-bold">{{ data.copies }}/{{ capacity }} <span class="text-lg font-semibold">{{ unit }}</span></p>
          </div>
          <div class="flex flex-col items-center justify-center rounded-2xl border border-line p-3 sm:w-40">
            <svg viewBox="0 0 100 100" class="h-20 w-20 -rotate-90" role="img" :aria-label="`${t('ld.usage')} ${percent}%`">
              <circle cx="50" cy="50" r="42" fill="none" stroke="currentColor" stroke-width="10" class="text-secondary" />
              <circle cx="50" cy="50" r="42" fill="none" stroke="currentColor" stroke-width="10" stroke-linecap="round" class="text-primary" :stroke-dasharray="RING" :stroke-dashoffset="RING * (1 - percent / 100)" />
              <text x="50" y="50" text-anchor="middle" dominant-baseline="central" transform="rotate(90 50 50)" class="fill-current text-xl font-bold">{{ percent }}%</text>
            </svg>
            <p class="text-xs text-ink/60">{{ t('ld.usage') }}</p>
          </div>
        </div>
        <div class="h-2.5 overflow-hidden rounded-full bg-secondary" role="presentation"><div class="grow-x bar-width h-full rounded-full bg-primary" :style="{ width: percent + '%' }"></div></div>

        <div>
          <h3 class="mb-3 flex items-center gap-2 font-semibold"><Icon name="list" :size="18" class="text-primary" />{{ t('ld.onShelf') }}</h3>
          <p v-if="!data.items.length" class="py-4 text-center text-sm text-ink/70">{{ t('ld.noItems') }}</p>
          <ul v-else class="grid max-h-72 grid-cols-3 gap-3 overflow-y-auto sm:grid-cols-4">
            <li v-for="b in data.items" :key="b.kind + b.id" class="min-w-0" :title="label(b)">
              <Cover :src="b.cover_url" :title="b.kind === 'card' ? b.title : localized(b, 'title')" :volume="b.volume_label" :kind="b.kind === 'card' ? 'cards' : 'books'" class="w-full rounded-lg" :class="b.kind === 'card' ? 'aspect-[5/7]' : 'aspect-[3/4]'" />
              <span class="mt-1 block truncate text-xs font-medium">{{ label(b) }}</span>
              <span class="text-[11px] text-ink/60">{{ b.quantity }} {{ t(b.kind === 'card' ? 'unit.cards' : 'unit.books') }}</span>
            </li>
          </ul>
        </div>
      </template>

      <div class="flex justify-end"><button type="button" class="btn btn-primary" data-autofocus @click="emit('close')">{{ t('action.close') }}</button></div>
    </div>
  </Modal>
</template>
