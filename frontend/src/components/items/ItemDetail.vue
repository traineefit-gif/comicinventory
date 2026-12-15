<script setup>
import { validPrice, validCover } from '@/utils/validation.js'
import { normIsbn, ISBN_RE } from '@/composables/useBookScanner.js'
import { computed, reactive } from 'vue'
import { api } from '@/api'
import { baht } from '@/utils/format.js'
import { t } from '@/i18n'
import { localized } from '@/utils/lang.js'
import Cover from '@/components/Cover.vue'
import DetailRow from '@/components/DetailRow.vue'
import Icon from '@/components/Icon.vue'
import Modal from '@/components/Modal.vue'
import StatusBadge from '@/components/StatusBadge.vue'

const props = defineProps({ item: Object, kind: { type: String, default: 'books' } })
const emit = defineEmits(['close', 'changed'])
const title = computed(() => localized(props.item, 'title'))
const author = computed(() => localized(props.item, 'author'))
const name = computed(() => title.value + (props.item.volume_label || props.item.volume != null ? ` · ${t('book.volume')} ${props.item.volume_label || props.item.volume}` : ''))
const unit = computed(() => t(props.kind === 'cards' ? 'unit.cards' : 'unit.books'))

// Edit form (books only). Only the fields that changed are sent.
const FIELDS = ['isbn', 'title_en', 'title_th', 'title_jp', 'author_en', 'author_th', 'author_jp', 'publisher', 'volume_label', 'publication_year', 'notes', 'cover_url', 'price', 'quantity']
const ed = reactive({ on: false, busy: false, error: '', f: {} })
const str = (v) => (v == null ? '' : String(v))
function startEdit() {
  Object.assign(ed, { on: true, busy: false, error: '', f: Object.fromEntries(FIELDS.map((k) => [k, str(props.item[k])])) })
}
async function saveEdit() {
  const f = ed.f
  const isbn = normIsbn(f.isbn)
  if (isbn && !ISBN_RE.test(isbn)) { ed.error = t('rc.invalid'); return } // empty = no ISBN
  const y = str(f.publication_year).trim()
  if (y && !(Number.isInteger(+y) && +y >= 1 && +y <= 9999)) { ed.error = t('rc.yearInvalid'); return }
  if (![f.title_en, f.title_th, f.title_jp].some((s) => s.trim())) { ed.error = t('rc.titleRequired'); return }
  if (!validCover(f.cover_url)) { ed.error = t('rc.coverInvalid'); return }
  if (f.price === '' ? props.item.price != null : !validPrice(f.price, 9999999)) { ed.error = t('be.priceInvalid'); return }
  const q = Number(f.quantity)
  if (f.quantity === '' ? props.item.quantity != null : !Number.isInteger(q) || q < 0 || q > 99999) { ed.error = t('be.qtyInvalid'); return }
  const body = {}
  for (const k of FIELDS) if (str(f[k]).trim() !== str(props.item[k]).trim()) body[k] = str(f[k]).trim()
  if (!Object.keys(body).length) { ed.on = false; return }
  ed.busy = true
  ed.error = ''
  try {
    const updated = await api.updateBook(props.item.id, body)
    ed.on = false
    emit('changed', updated)
  } catch (e) { ed.error = e.status === 409 ? t('be.isbnTaken') : t('form.saveError') } finally { ed.busy = false }
}
const INPUT = 'mt-1 h-10 w-full rounded-xl border border-line bg-surface px-3 text-sm font-semibold focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary/30'
</script>

<template>
  <Modal :width="ed.on ? 'max-w-2xl' : 'max-w-lg'" @close="emit('close')">
    <div class="p-5">
      <div class="flex gap-4">
        <Cover :src="item.cover_url" :title="title" :volume="item.volume" :kind="kind" class="w-32 shrink-0 rounded-xl" :class="kind === 'cards' ? 'aspect-[5/7]' : 'aspect-[3/4]'" />
        <div class="min-w-0 flex-1 space-y-2">
          <h2 id="dlg-title" class="text-lg font-bold">{{ name }}</h2>
          <StatusBadge :status="item.status" />
          <p v-if="kind === 'cards'" class="truncate text-xs text-ink/70">{{ item.subtitle }}</p>
          <div v-if="kind === 'books' && !ed.on">
            <button type="button" class="btn !min-h-8 gap-1.5 !px-2.5 !text-xs" @click="startEdit"><Icon name="pencil" :size="13" />{{ t('be.edit') }}</button>
          </div>
        </div>
      </div>

      <form v-if="ed.on" class="mt-4 space-y-3 rounded-2xl border border-line p-4" novalidate @submit.prevent="saveEdit">
        <div class="grid gap-3 sm:grid-cols-3">
          <label class="block text-xs font-medium text-ink/70">{{ t('detail.isbn') }}<input v-model="ed.f.isbn" data-autofocus inputmode="numeric" :placeholder="t('rc.fIsbnPh')" :class="INPUT"></label>
          <label class="block text-xs font-medium text-ink/70">{{ t('book.volume') }}<input v-model="ed.f.volume_label" :class="INPUT"></label>
          <label class="block text-xs font-medium text-ink/70">{{ t('rc.fYear') }}<input v-model="ed.f.publication_year" type="number" min="1" max="9999" inputmode="numeric" :class="INPUT"></label>
        </div>
        <fieldset class="grid gap-3 sm:grid-cols-3">
          <legend class="mb-1 text-xs font-semibold">{{ t('rc.gTitle') }} <span class="font-normal text-ink/60">({{ t('rc.gTitleHint') }})</span></legend>
          <label class="block text-xs font-medium text-ink/70">EN<input v-model="ed.f.title_en" :class="INPUT"></label>
          <label class="block text-xs font-medium text-ink/70">TH<input v-model="ed.f.title_th" :class="INPUT"></label>
          <label class="block text-xs font-medium text-ink/70">JP<input v-model="ed.f.title_jp" :class="INPUT"></label>
        </fieldset>
        <fieldset class="grid gap-3 sm:grid-cols-3">
          <legend class="mb-1 text-xs font-semibold">{{ t('detail.author') }}</legend>
          <label class="block text-xs font-medium text-ink/70">EN<input v-model="ed.f.author_en" :class="INPUT"></label>
          <label class="block text-xs font-medium text-ink/70">TH<input v-model="ed.f.author_th" :class="INPUT"></label>
          <label class="block text-xs font-medium text-ink/70">JP<input v-model="ed.f.author_jp" :class="INPUT"></label>
        </fieldset>
        <div class="grid gap-3 sm:grid-cols-3">
          <label class="block text-xs font-medium text-ink/70">{{ t('detail.publisher') }}<input v-model="ed.f.publisher" :class="INPUT"></label>
          <label class="block text-xs font-medium text-ink/70">{{ t('detail.price') }}<input v-model="ed.f.price" type="number" min="0" step="0.01" inputmode="decimal" :class="INPUT"></label>
          <label class="block text-xs font-medium text-ink/70">{{ t('detail.quantity') }} ({{ unit }})<input v-model="ed.f.quantity" type="number" min="0" step="1" inputmode="numeric" :class="INPUT"></label>
        </div>
        <label class="block text-xs font-medium text-ink/70">{{ t('rc.fCover') }}<input v-model="ed.f.cover_url" type="url" :class="INPUT"></label>
        <label class="block text-xs font-medium text-ink/70">{{ t('rc.fNotes') }}<textarea v-model="ed.f.notes" rows="2" maxlength="1000" class="mt-1 w-full rounded-xl border border-line bg-surface px-3 py-2 text-sm font-semibold focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary/30"></textarea></label>
        <p class="text-xs text-ink/60">{{ t('be.qtyHint') }}</p>
        <p v-if="ed.error" role="alert" class="text-xs font-medium text-danger">{{ ed.error }}</p>
        <div class="flex gap-2">
          <button type="submit" class="btn btn-primary !min-h-9 !px-3 !text-[13px]" :disabled="ed.busy">{{ t('form.save') }}</button>
          <button type="button" class="btn !min-h-9 !px-3 !text-[13px]" :disabled="ed.busy" @click="ed.on = false">{{ t('action.cancel') }}</button>
        </div>
      </form>

      <dl v-else class="mt-4">
        <DetailRow v-if="item.isbn" :label="t('detail.isbn')">{{ item.isbn }}</DetailRow>
        <DetailRow v-if="kind === 'books'" :label="t('detail.title')">{{ title }}</DetailRow>
        <DetailRow v-if="author" :label="t('detail.author')">{{ author }}</DetailRow>
        <DetailRow v-if="item.publisher" :label="t('detail.publisher')">{{ item.publisher }}</DetailRow>
        <DetailRow v-if="item.publication_year" :label="t('rc.fYear')">{{ item.publication_year }}</DetailRow>
        <DetailRow :label="t('detail.location')">{{ item.location_code || t('detail.noLocation') }}</DetailRow>
        <DetailRow v-if="item.price != null" :label="t('detail.price')">{{ baht(item.price) }}</DetailRow>
        <DetailRow :label="t('detail.quantity')"><template v-if="item.quantity != null">{{ item.quantity }} {{ unit }}</template><template v-else>{{ t('status.notCounted') }}</template></DetailRow>
        <DetailRow v-if="item.notes" :label="t('rc.fNotes')"><span class="whitespace-pre-line">{{ item.notes }}</span></DetailRow>
      </dl>
      <div class="mt-5 flex justify-end"><button type="button" class="btn btn-primary" :data-autofocus="ed.on ? undefined : ''" @click="emit('close')">{{ t('action.close') }}</button></div>
    </div>
  </Modal>
</template>
