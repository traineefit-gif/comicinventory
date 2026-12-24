<script setup>
import { validPrice, validHttpUrl } from '@/utils/validation.js'
import { normIsbn, ISBN_RE } from '@/composables/useBookScanner.js'
import { isbnChecksumOk } from '@/utils/bookCode.js'
import { computed, onBeforeUnmount, reactive, ref, watch } from 'vue'
import { api } from '@/api'
import { baht } from '@/utils/format.js'
import { t } from '@/i18n'
import { localized } from '@/utils/lang.js'
import { describeCard } from '@/utils/cardDescribe.js'
import Cover from '@/components/Cover.vue'
import Icon from '@/components/Icon.vue'
import Modal from '@/components/Modal.vue'
import StatusBadge from '@/components/StatusBadge.vue'

const props = defineProps({ item: Object, kind: { type: String, default: 'books' } })
const emit = defineEmits(['close', 'changed', 'delete'])
const title = computed(() => localized(props.item, 'title'))
const author = computed(() => localized(props.item, 'author'))
const name = computed(() => title.value + (props.item.volume_label || props.item.volume != null ? ` · ${t('book.volume')} ${props.item.volume_label || props.item.volume}` : ''))
const unit = computed(() => t(props.kind === 'cards' ? 'unit.cards' : 'unit.books'))

// Edit form. Only the fields that changed are sent.
const FIELDS = ['isbn', 'title_en', 'title_th', 'title_jp', 'author_en', 'author_th', 'author_jp', 'publisher', 'volume_label', 'publication_year', 'publication_language', 'notes', 'cover_url', 'price', 'cost', 'quantity']
// cards: the product type stays as received, so a single shows finish / condition and a box / pack its barcode fields
// The same fields as the receive form for that type; the line under the name ("subtitle") is rebuilt from them, not typed.
const cardKind = computed(() => props.item.product_type ?? 'single')
const isSingle = computed(() => cardKind.value === 'single')
const CARD_FIELDS = computed(() => (isSingle.value
  ? ['title', 'category', 'set_name', 'set_code', 'card_number', 'rarity', 'language', 'hp', 'illustrator']
  : ['title', 'product_code', 'ean13', 'set_code', 'units_per', 'language']).concat('cover_url', 'price', 'quantity'))
const fieldValue = (k) => (k === 'category' ? props.item.categories?.[0] : props.item[k])
const cardSummary = computed(() => describeCard(cardKind.value, { ...props.item, ...Object.fromEntries(Object.entries(ed.f).map(([k, v]) => [k, str(v).trim()])) }))
const fieldsOf = () => (props.kind === 'cards' ? CARD_FIELDS.value : FIELDS)
const ed = reactive({ on: false, busy: false, error: '', f: {} })
const str = (v) => (v == null ? '' : String(v))
function startEdit() {
  Object.assign(ed, { on: true, busy: false, error: '', f: Object.fromEntries(fieldsOf().map((k) => [k, str(props.kind === 'cards' ? fieldValue(k) : props.item[k])])) })
}
async function saveCard() {
  const f = ed.f
  if (!f.title.trim()) { ed.error = t('ce.nameRequired'); return }
  if (!isSingle.value && !/^[0-9]{13}$/.test(f.ean13.trim())) { ed.error = t('ce.eanInvalid'); return }
  const hp = str(f.hp).trim()
  if (hp && !(Number.isInteger(+hp) && +hp >= 1 && +hp <= 99999)) { ed.error = t('ce.hpInvalid'); return }
  if (!validHttpUrl(f.cover_url)) { ed.error = t('rc.coverInvalid'); return }
  if (f.price !== '' && !validPrice(f.price, 9999999)) { ed.error = t('be.priceInvalid'); return } // empty = no price
  const q = Number(f.quantity)
  if (f.quantity === '' ? props.item.quantity != null : !Number.isInteger(q) || q < 0 || q > 99999) { ed.error = t('be.qtyInvalid'); return }
  const body = {}
  for (const k of CARD_FIELDS.value) if (str(f[k]).trim() !== str(fieldValue(k)).trim()) body[k] = str(f[k]).trim()
  if (cardSummary.value !== str(props.item.subtitle)) body.subtitle = cardSummary.value
  if (!Object.keys(body).length) { ed.on = false; return }
  ed.busy = true
  ed.error = ''
  try {
    const updated = await api.updateCard(props.item.id, body)
    ed.on = false
    emit('changed', updated)
  } catch (e) { ed.error = e.status === 409 ? t('ce.eanTaken') : t('form.saveError') } finally { ed.busy = false }
}
async function saveEdit() {
  if (props.kind === 'cards') return saveCard()
  const f = ed.f
  const isbn = normIsbn(f.isbn)
  if (isbn && !ISBN_RE.test(isbn)) { ed.error = t('rc.invalid'); return } // empty = no ISBN
  if (isbn && isbn !== props.item.isbn && !isbnChecksumOk(isbn)) { ed.error = t('rc.checkDigit'); return } // a typo saved earlier may stay
  const y = str(f.publication_year).trim()
  if (y && !(Number.isInteger(+y) && +y >= 1 && +y <= 9999)) { ed.error = t('rc.yearInvalid'); return }
  if (![f.title_en, f.title_th, f.title_jp].some((s) => s.trim())) { ed.error = t('rc.titleRequired'); return }
  if (!validHttpUrl(f.cover_url)) { ed.error = t('rc.coverInvalid'); return }
  if (f.price === '' ? props.item.price != null : !validPrice(f.price, 9999999)) { ed.error = t('be.priceInvalid'); return }
  if (f.cost !== '' && !validPrice(f.cost, 9999999)) { ed.error = t('be.costInvalid'); return } // empty = clear the cost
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
// View: copy ISBN, enlarge cover, quantity pill coloured by status.
const copied = ref(false)
let copyTimer
async function copyIsbn() {
  try { await navigator.clipboard.writeText(props.item.isbn); copied.value = true; clearTimeout(copyTimer); copyTimer = setTimeout(() => { copied.value = false }, 1500) } catch { /* clipboard blocked */ }
}
const zoom = ref(false)
const onZoomKey = (e) => { if (e.key === 'Escape') { e.stopPropagation(); zoom.value = false } }
watch(zoom, (on) => document[on ? 'addEventListener' : 'removeEventListener']('keydown', onZoomKey, true))
onBeforeUnmount(() => { clearTimeout(copyTimer); document.removeEventListener('keydown', onZoomKey, true) })
const QTY_TONE = { in_stock: 'bg-success/12 text-success', low_stock: 'bg-warning/12 text-warning', out_of_stock: 'bg-danger/12 text-danger', not_counted: 'bg-muted/15 text-muted' }
const qtyTone = computed(() => QTY_TONE[props.item.status] ?? QTY_TONE.in_stock)
const ROW = 'grid grid-cols-[minmax(0,9rem)_1fr] items-center gap-3 py-1.5'
const LABEL = 'flex items-center gap-2.5 text-sm text-ink/70'
const VALUE = 'flex min-h-9 items-center justify-end gap-2 rounded-xl bg-secondary/40 px-3 py-1.5 text-right text-sm font-semibold break-words'
const INPUT = 'entry-input mt-1.5 h-10 w-full min-w-0 rounded-lg px-3 text-sm'
const LANGS = [['jp', '日本語', 'ja'], ['en', 'English', 'en'], ['th', 'ไทย', 'th']]
const EXAMPLE = { title_jp: 'ONE PIECE', title_en: 'One Piece', title_th: 'วันพีซ', author_jp: '尾田栄一郎', author_en: 'Eiichiro Oda', author_th: 'เออิจิโระ โอดะ' }
// While editing, the cover shows the URL being typed.
const coverSrc = computed(() => (ed.on ? ed.f.cover_url?.trim() || null : props.item.cover_url))
</script>

<template>
  <Modal :width="ed.on ? 'max-w-2xl' : 'max-w-lg'" @close="emit('close')">
    <div class="relative p-5">
      <button type="button" class="absolute right-3 top-3 grid h-9 w-9 place-items-center rounded-full text-ink/60 hover:bg-secondary/60 hover:text-ink" :aria-label="t('action.close')" @click="emit('close')"><Icon name="x" :size="20" /></button>
      <div class="flex gap-4 border-b border-line pb-4 pr-8">
        <button type="button" class="group relative w-32 shrink-0 overflow-hidden rounded-xl ring-2 ring-secondary shadow-sm" :class="kind === 'cards' ? 'aspect-[5/7]' : 'aspect-[3/4]'" :disabled="!item.cover_url" :aria-label="t('detail.viewImage')" @click="zoom = true">
          <Cover :src="coverSrc" :title="title" :volume="item.volume" :kind="kind" class="h-full w-full" />
          <span v-if="item.cover_url" class="absolute inset-x-0 bottom-0 flex items-center justify-center gap-1 bg-gradient-to-t from-black/70 to-transparent pb-1.5 pt-5 text-[11px] font-semibold text-white"><Icon name="search" :size="12" />{{ t('detail.viewImage') }}</span>
        </button>
        <div class="flex min-w-0 flex-1 flex-col items-start gap-3 pt-1">
          <h2 id="dlg-title" class="text-xl font-bold leading-snug">{{ name }}</h2>
          <StatusBadge :status="item.status" />
          <p v-if="kind === 'cards'" class="w-full truncate text-xs text-ink/70">{{ item.subtitle }}</p>
          <div v-if="!ed.on" class="flex flex-wrap gap-2">
            <button type="button" class="btn !min-h-9 gap-1.5 !rounded-full !px-3.5 !text-xs text-primary" @click="startEdit"><Icon name="pencil" :size="14" />{{ t(kind === 'cards' ? 'ce.edit' : 'be.edit') }}</button>
            <button type="button" class="btn !min-h-9 gap-1.5 !rounded-full !px-3.5 !text-xs text-danger hover:!border-danger/40 hover:!bg-danger/10" @click="emit('delete', item)"><Icon name="trash" :size="14" />{{ t('action.delete') }}</button>
          </div>
        </div>
      </div>

      <form v-if="ed.on" class="entry-form mt-4 grid gap-3" novalidate @submit.prevent="saveEdit">
        <template v-if="kind === 'cards'">
        <!-- the same fields, in the same order, as the receive form for this type -->
        <section class="entry-section" aria-labelledby="edit-card">
          <h3 id="edit-card" class="entry-heading"><Icon :name="isSingle ? 'cards' : 'box'" :size="17" />{{ t(isSingle ? 'cd.startSingle' : item.product_type === 'box' ? 'cd.kindBox' : 'cd.kindPack') }}</h3>
          <!-- box / pack: product name, product code, EAN-13, set code, packs per box or cards per pack, language -->
          <template v-if="!isSingle">
            <div class="entry-grid">
              <label class="block text-sm font-medium">{{ t('cd.productName') }} <span class="text-danger">*</span><input v-model="ed.f.title" data-autofocus maxlength="150" placeholder="Aura Seeker" :class="INPUT"></label>
              <label class="block text-sm font-medium">{{ t('cd.productCode') }}<input v-model="ed.f.product_code" maxlength="40" placeholder="MEGA M7" :class="INPUT"></label>
            </div>
            <div class="entry-grid">
              <label class="block text-sm font-medium">EAN-13 <span class="text-danger">*</span><input v-model="ed.f.ean13" inputmode="numeric" maxlength="13" autocomplete="off" :class="INPUT"></label>
              <label v-if="!item.card_set_id" class="block text-sm font-medium">{{ t('cd.setCode') }}<input v-model="ed.f.set_code" maxlength="40" placeholder="M7" :class="INPUT"></label>
            </div>
            <div class="entry-grid">
              <label class="block text-sm font-medium">{{ t(item.product_type === 'box' ? 'cd.packsPerBox' : 'cd.cardsPerPack') }}<input v-model="ed.f.units_per" type="number" min="1" max="10000" inputmode="numeric" :placeholder="item.product_type === 'box' ? '30' : '5'" :class="INPUT"></label>
              <label class="block text-sm font-medium">{{ t('cp.language') }}<input v-model="ed.f.language" maxlength="48" placeholder="Japanese" :class="INPUT"></label>
            </div>
          </template>
          <!-- single: name, game, set name, set code, number, rarity, language, HP, illustrator -->
          <template v-else>
            <div class="entry-grid">
              <label class="block text-sm font-medium">{{ t('cd.name') }} <span class="text-danger">*</span><input v-model="ed.f.title" data-autofocus maxlength="150" :class="INPUT"></label>
              <label class="block text-sm font-medium">{{ t('cp.game') }}<input v-model="ed.f.category" maxlength="64" placeholder="Pokémon TCG" :class="INPUT"></label>
            </div>
            <div v-if="!item.card_set_id" class="entry-grid"><!-- a card in a card set takes its set from the set -->
              <label class="block text-sm font-medium">{{ t('cd.setName') }}<input v-model="ed.f.set_name" maxlength="80" placeholder="Violet ex" :class="INPUT"></label>
              <label class="block text-sm font-medium">{{ t('cd.setCode') }}<input v-model="ed.f.set_code" maxlength="40" placeholder="SV1V" :class="INPUT"></label>
            </div>
            <div class="entry-grid entry-grid-three">
              <label class="block text-sm font-medium">{{ t('cp.number') }}<input v-model="ed.f.card_number" maxlength="40" placeholder="028/078" :class="INPUT"></label>
              <label class="block text-sm font-medium">{{ t('cp.rarity') }}<input v-model="ed.f.rarity" maxlength="48" placeholder="RR" :class="INPUT"></label>
              <label class="block text-sm font-medium">{{ t('cp.language') }}<input v-model="ed.f.language" maxlength="48" placeholder="Japanese" :class="INPUT"></label>
            </div>
            <div class="entry-grid">
              <label class="block text-sm font-medium">HP<input v-model="ed.f.hp" type="number" min="1" max="99999" inputmode="numeric" placeholder="330" :class="INPUT"></label>
              <label class="block text-sm font-medium">{{ t('cd.illustrator') }}<input v-model="ed.f.illustrator" maxlength="80" placeholder="hncl" :class="INPUT"></label>
            </div>
          </template>
          <label class="block text-sm font-medium">{{ t('rc.fCover') }}<input v-model="ed.f.cover_url" type="url" inputmode="url" maxlength="500" placeholder="https://example.com/cover.jpg" :class="INPUT"></label>
        </section>

        <section class="entry-section entry-stock" aria-labelledby="edit-card-stock">
          <h3 id="edit-card-stock" class="entry-heading"><Icon name="box" :size="17" />{{ t('rc.sectionStock') }}</h3>
          <div class="entry-grid">
            <label class="block text-sm font-medium">{{ t('detail.quantity') }} ({{ unit }})<input v-model="ed.f.quantity" type="number" min="0" max="99999" step="1" inputmode="numeric" :placeholder="t('status.notCounted')" :class="INPUT"></label>
            <label class="block text-sm font-medium">{{ t('rc.fPrice') }}<input v-model="ed.f.price" type="number" min="0" step="0.01" inputmode="decimal" placeholder="0.00" :class="INPUT"></label>
          </div>
          <p class="entry-hint !mt-0">{{ t('be.qtyHint') }}</p>
        </section>
        </template>

        <template v-else>
        <section class="entry-section" aria-labelledby="edit-basics">
          <h3 id="edit-basics" class="entry-heading"><Icon name="book" :size="17" />{{ t('rc.sectionBasics') }}</h3>
          <label class="block text-sm font-medium">{{ t('rc.fIsbn') }}<input v-model="ed.f.isbn" data-autofocus inputmode="numeric" maxlength="20" :placeholder="t('rc.fIsbnPh')" :class="INPUT"></label>
          <fieldset v-for="prefix in ['title', 'author']" :key="prefix" class="min-w-0">
            <legend class="mb-2 text-sm font-semibold">
              {{ t(prefix === 'title' ? 'rc.gTitle' : 'rc.gAuthor') }}
              <span v-if="prefix === 'title'" class="entry-muted ml-1 text-xs font-normal">({{ t('rc.gTitleHint') }})</span>
            </legend>
            <div class="entry-grid entry-grid-three">
              <label v-for="[key, label, lang] in LANGS" :key="key" class="entry-muted block text-xs font-medium">
                <span :lang="lang">{{ label }}</span>
                <input v-model="ed.f[`${prefix}_${key}`]" :lang="lang" maxlength="200" :placeholder="EXAMPLE[`${prefix}_${key}`]" :class="INPUT">
              </label>
            </div>
          </fieldset>
          <div class="entry-grid">
            <label class="block text-sm font-medium">{{ t('rc.fLanguage') }}<input v-model="ed.f.publication_language" maxlength="80" :placeholder="t('rc.exLanguage')" :class="INPUT"></label>
            <label class="block text-sm font-medium">{{ t('rc.fYear') }}<input v-model="ed.f.publication_year" type="number" min="1" max="9999" inputmode="numeric" placeholder="2015" :class="INPUT"></label>
          </div>
        </section>

        <section class="entry-section" aria-labelledby="edit-details">
          <h3 id="edit-details" class="entry-heading"><Icon name="clipboard" :size="17" />{{ t('rc.sectionDetails') }}</h3>
          <div class="entry-grid">
            <label class="block text-sm font-medium">{{ t('rc.fPublisher') }}<input v-model="ed.f.publisher" lang="en" maxlength="120" placeholder="Shueisha" :class="INPUT"></label>
            <label class="block text-sm font-medium">{{ t('rc.fVolume') }}<input v-model="ed.f.volume_label" maxlength="20" placeholder="1" :class="INPUT"></label>
          </div>
          <label class="block text-sm font-medium">{{ t('rc.fCover') }}
            <input v-model="ed.f.cover_url" type="url" inputmode="url" maxlength="500" placeholder="https://example.com/cover.jpg" :class="INPUT">
            <span class="entry-hint">{{ t('rc.fCoverHint') }}</span>
          </label>
          <label class="block text-sm font-medium">{{ t('rc.fNotes') }}<textarea v-model="ed.f.notes" rows="2" maxlength="1000" :placeholder="t('rc.exNotes')" :class="[INPUT, '!h-auto min-h-20 resize-y py-2']"></textarea></label>
        </section>

        <section class="entry-section entry-stock" aria-labelledby="edit-stock">
          <h3 id="edit-stock" class="entry-heading"><Icon name="box" :size="17" />{{ t('rc.sectionStock') }}</h3>
          <div class="entry-grid entry-grid-four">
            <label class="block text-sm font-medium">{{ t('detail.quantity') }} ({{ unit }})<input v-model="ed.f.quantity" type="number" min="0" max="99999" step="1" inputmode="numeric" :placeholder="t('status.notCounted')" :class="INPUT"></label>
            <label class="block text-sm font-medium">{{ t('rc.fCost') }}<input v-model="ed.f.cost" type="number" min="0" step="0.01" inputmode="decimal" placeholder="0.00" :class="INPUT"></label>
            <label class="block text-sm font-medium">{{ t('rc.fPrice') }}<input v-model="ed.f.price" type="number" min="0" step="0.01" inputmode="decimal" placeholder="0.00" :class="INPUT"></label>
            <div class="text-sm font-medium">{{ t('rc.fShelf') }}
              <p class="mt-1.5 flex h-10 items-center gap-1.5 rounded-lg border border-dashed border-line px-3 text-sm"><Icon name="pin" :size="14" class="text-primary" />{{ item.location_code ? t('detail.shelf', { code: item.location_code }) : t('detail.noLocation') }}</p>
              <span class="entry-hint">{{ t('be.shelfHint') }}</span>
            </div>
          </div>
          <p class="entry-hint !mt-0">{{ t('be.qtyHint') }}</p>
        </section>
        </template>

        <p v-if="ed.error" role="alert" class="entry-error">{{ ed.error }}</p>
        <div class="flex justify-end gap-2">
          <button type="button" class="btn" :disabled="ed.busy" @click="ed.on = false">{{ t('action.cancel') }}</button>
          <button type="submit" class="btn btn-primary gap-1.5" :disabled="ed.busy"><Icon name="check" :size="16" />{{ t('form.save') }}</button>
        </div>
      </form>

      <dl v-else class="mt-3 divide-y divide-line/60">
        <div v-if="item.isbn" :class="ROW"><dt :class="LABEL"><Icon name="book" :size="18" />{{ t('detail.isbn') }}</dt><dd :class="VALUE"><span class="tabular-nums">{{ item.isbn }}</span><button type="button" class="grid h-7 w-7 shrink-0 place-items-center rounded-lg bg-surface text-ink/60 shadow-sm hover:text-primary" :title="copied ? t('detail.copied') : t('detail.copy')" :aria-label="t('detail.copy')" @click="copyIsbn"><Icon :name="copied ? 'check' : 'copy'" :size="14" /></button></dd></div>
        <div v-if="kind === 'books'" :class="ROW"><dt :class="LABEL"><Icon name="bookmark" :size="18" />{{ t('detail.title') }}</dt><dd :class="VALUE">{{ title }}</dd></div>
        <div v-if="kind === 'cards' && (item.set_code || item.set_name)" :class="ROW"><dt :class="LABEL"><Icon name="layers" :size="18" />{{ t('cs.pick') }}</dt><dd :class="VALUE">{{ [item.set_game, item.set_code, item.set_name].filter(Boolean).join(' · ') }}</dd></div>
        <template v-if="kind === 'cards'">
          <div v-for="[field, label, value] in [
            ['ean13', 'EAN-13', item.ean13], ['product_code', t('cd.productCode'), item.product_code], ['card_number', t('cp.number'), item.card_number], ['rarity', t('cp.rarity'), item.rarity],
            ['language', t('cp.language'), item.language], ['hp', 'HP', item.hp], ['illustrator', t('cd.illustrator'), item.illustrator],
            ['finish', t('cd.finish'), item.finish === 'foil' ? 'Foil' : item.finish === 'normal' ? 'Normal' : ''], ['card_condition', t('cd.condition'), item.card_condition],
            ['units_per', t(item.product_type === 'box' ? 'cd.packsPerBox' : 'cd.cardsPerPack'), item.product_type !== 'single' && item.units_per],
          ].filter(row => row[2])" :key="field" :class="ROW"><dt :class="LABEL"><Icon name="info" :size="18" />{{ label }}</dt><dd :class="VALUE">{{ value }}</dd></div>
        </template>
        <div v-if="author" :class="ROW"><dt :class="LABEL"><Icon name="user" :size="18" />{{ t('detail.author') }}</dt><dd :class="VALUE">{{ author }}</dd></div>
        <div v-if="item.publisher" :class="ROW"><dt :class="LABEL"><Icon name="building" :size="18" />{{ t('detail.publisher') }}</dt><dd :class="VALUE">{{ item.publisher }}</dd></div>
        <div v-if="kind === 'books' && item.volume_label" :class="ROW"><dt :class="LABEL"><Icon name="list" :size="18" />{{ t('rc.fVolume') }}</dt><dd :class="VALUE">{{ item.volume_label }}</dd></div>
        <div v-if="item.publication_year" :class="ROW"><dt :class="LABEL"><Icon name="calendar" :size="18" />{{ t('rc.fYear') }}</dt><dd :class="VALUE">{{ item.publication_year }}</dd></div>
        <div v-if="item.publication_language" :class="ROW"><dt :class="LABEL"><Icon name="globe" :size="18" />{{ t('rc.fLanguage') }}</dt><dd :class="VALUE">{{ item.publication_language }}</dd></div>
        <div v-if="item.website_url" :class="ROW"><dt :class="LABEL"><Icon name="globe" :size="18" />{{ t('rc.fWebsite') }}</dt><dd :class="VALUE"><a :href="item.website_url" target="_blank" rel="noopener noreferrer" class="break-all text-primary underline">{{ item.website_url }}</a></dd></div>
        <div :class="ROW"><dt :class="LABEL"><Icon name="layers" :size="18" />{{ t('detail.location') }}</dt><dd :class="VALUE">
          <span v-if="item.location_code" class="inline-flex items-center gap-1.5 rounded-full bg-primary/12 px-3 py-1 text-primary"><Icon name="pin" :size="14" />{{ t('detail.shelf', { code: item.location_code }) }}</span>
          <span v-else class="text-ink/60">{{ t('detail.noLocation') }}</span>
        </dd></div>
        <div v-if="item.price != null" :class="ROW"><dt :class="LABEL"><Icon name="money" :size="18" />{{ t('detail.price') }}</dt><dd :class="VALUE">{{ baht(item.price) }}</dd></div>
        <div v-if="kind === 'books' && item.cost != null" :class="ROW"><dt :class="LABEL"><Icon name="money" :size="18" />{{ t('detail.cost') }}</dt><dd :class="VALUE">{{ baht(item.cost) }}</dd></div>
        <div :class="ROW"><dt :class="LABEL"><Icon name="clock" :size="18" />{{ t('detail.quantity') }}</dt><dd :class="VALUE">
          <span class="inline-flex items-center gap-1.5 rounded-full px-3 py-1" :class="qtyTone"><Icon name="box" :size="14" /><template v-if="item.quantity != null">{{ t('detail.has', { n: item.quantity, unit }) }}</template><template v-else>{{ t('status.notCounted') }}</template></span>
        </dd></div>
        <div v-if="item.notes" :class="ROW"><dt :class="LABEL"><Icon name="note" :size="18" />{{ t('rc.fNotes') }}</dt><dd :class="VALUE" class="!justify-start !text-left font-medium"><span class="whitespace-pre-line">{{ item.notes }}</span></dd></div>
      </dl>

      <div v-if="!ed.on" class="mt-5 flex items-stretch gap-3">
        <p class="flex flex-1 items-center gap-2.5 rounded-xl bg-secondary/40 px-3 py-2.5 text-xs text-ink/70"><Icon name="info" :size="18" class="shrink-0 text-primary" />{{ t('detail.disclaimer') }}</p>
        <button type="button" class="btn btn-primary ml-auto gap-1.5 !px-6" data-autofocus @click="emit('close')"><Icon name="check" :size="16" />{{ t('action.close') }}</button>
      </div>
    </div>

    <Teleport to="body">
      <div v-if="zoom" class="fixed inset-0 z-[60] flex items-center justify-center bg-black/85 p-4" role="dialog" aria-modal="true" :aria-label="title" @mousedown.self="zoom = false">
        <img :src="item.cover_url" :alt="title" referrerpolicy="no-referrer" class="max-h-full max-w-full rounded-xl object-contain shadow-2xl">
        <button type="button" class="absolute right-4 top-4 grid h-10 w-10 place-items-center rounded-full bg-white/15 text-white hover:bg-white/25" :aria-label="t('action.close')" @click="zoom = false"><Icon name="x" :size="22" /></button>
      </div>
    </Teleport>
  </Modal>
</template>
