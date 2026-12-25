<script setup>
import { computed, ref } from 'vue'
import { api } from '@/api'
import { t } from '@/i18n'
import { baht, num } from '@/utils/format.js'
import { localized } from '@/utils/lang.js'
import { MAX_ROWS, parsePriceList } from '@/utils/priceImport.js'
import Icon from '@/components/Icon.vue'
import Modal from '@/components/Modal.vue'

// Import selling prices and costs from a CSV file or cells pasted from Excel: read, check against the books in stock,
// show what will change, then save in batches. Nothing is saved before "Save".
const emit = defineEmits(['close', 'done'])
const SHOWN = 200

const step = ref('input') // input -> preview -> saving
const text = ref('')
const fileName = ref('')
const busy = ref(false)
const error = ref('')
const result = ref(null) // { rows, tooMany } with each row's book and status
const progress = ref({ done: 0, total: 0 })

// Excel saves "CSV" in the Windows Thai code page unless "CSV UTF-8" is picked: try UTF-8 first, then windows-874
async function readFile(e) {
  const file = e.target.files?.[0]
  if (!file) return
  const bytes = new Uint8Array(await file.arrayBuffer())
  let s = new TextDecoder('utf-8').decode(bytes)
  if (s.includes('\uFFFD')) { try { s = new TextDecoder('windows-874').decode(bytes) } catch { /* keep UTF-8 */ } }
  text.value = s
  fileName.value = file.name
}

const sameMoney = (a, b) => a != null && b != null && Number(a) === Number(b)
async function check() {
  error.value = ''
  const parsed = parsePriceList(text.value)
  if (!parsed.rows.length) { error.value = t('imp.nothing'); return }
  busy.value = true
  try {
    const isbns = [...new Set(parsed.rows.filter((r) => !r.error).map((r) => r.isbn))]
    const { books } = isbns.length ? await api.matchPrices(isbns) : { books: {} }
    for (const r of parsed.rows) {
      if (r.error) { r.status = 'error'; continue }
      r.book = books[r.isbn]
      if (!r.book) { r.status = 'missing'; continue }
      r.newPrice = r.price !== undefined && !sameMoney(r.price, r.book.price)
      r.newCost = r.cost !== undefined && !sameMoney(r.cost, r.book.cost)
      r.status = r.newPrice || r.newCost ? 'change' : 'same'
      const price = r.price ?? r.book.price
      const cost = r.cost ?? r.book.cost
      r.belowCost = price != null && cost != null && Number(price) < Number(cost)
    }
    result.value = parsed
    step.value = 'preview'
  } catch {
    error.value = t('imp.checkError')
  } finally { busy.value = false }
}

const rows = computed(() => result.value?.rows ?? [])
const count = (status) => rows.value.filter((r) => r.status === status).length
const counts = computed(() => ({ change: count('change'), same: count('same'), missing: count('missing'), error: count('error'), below: rows.value.filter((r) => r.status === 'change' && r.belowCost).length }))
// problems first, then the changes, then the rest; only the first SHOWN rows are drawn
const ORDER = { error: 0, missing: 1, change: 2, same: 3 }
const sorted = computed(() => [...rows.value].sort((a, b) => ORDER[a.status] - ORDER[b.status] || a.line - b.line))
const shown = computed(() => sorted.value.slice(0, SHOWN))
const bookName = (b) => localized(b, 'title') || localized({ title_th: b.series_th, title_en: b.series_en, title_jp: b.series_jp }, 'title') || b.isbn
const problem = (r) => r.status === 'missing' ? t('imp.missing') : t(r.error, { line: r.first })

async function save() {
  const items = rows.value.filter((r) => r.status === 'change').map((r) => ({
    id: r.book.id, ...(r.newPrice && { price: r.price }), ...(r.newCost && { cost: r.cost }),
  }))
  if (!items.length) return
  step.value = 'saving'
  error.value = ''
  progress.value = { done: 0, total: items.length }
  let updated = 0
  try {
    for (let i = 0; i < items.length; i += 200) {
      updated += (await api.saveBookPrices(items.slice(i, i + 200))).updated
      progress.value = { done: Math.min(i + 200, items.length), total: items.length }
    }
    emit('done', updated)
  } catch {
    // batches already saved stay saved: say how far it got
    error.value = t('imp.saveError', { n: num(updated) })
    step.value = 'preview'
    if (updated) emit('done', updated, true)
  }
}
</script>

<template>
  <Modal labelledby="imp-title" width="max-w-4xl" :locked="busy || step === 'saving'" @close="emit('close')">
    <div class="p-5">
      <h2 id="imp-title" class="text-lg font-bold">{{ t('imp.title') }}</h2>

      <template v-if="step === 'input'">
        <p class="mt-2 text-sm text-ink/80">{{ t('imp.help') }}</p>
        <pre class="mt-2 overflow-x-auto rounded-lg bg-secondary/40 px-3 py-2 text-xs text-ink/80">ISBN,ราคา,ทุน
9784088725093,150,95
9784063952384,135,</pre>
        <label class="mt-4 flex flex-wrap items-center gap-3 text-sm">
          <span class="btn cursor-pointer focus-within:ring-2 focus-within:ring-primary/40"><Icon name="upload" :size="16" />{{ t('imp.pickFile') }}
            <input type="file" accept=".csv,.tsv,.txt,text/csv,text/plain" class="sr-only" @change="readFile"></span>
          <span class="text-ink/60">{{ fileName || t('imp.orPaste') }}</span>
        </label>
        <label for="imp-text" class="sr-only">{{ t('imp.paste') }}</label>
        <textarea id="imp-text" v-model="text" rows="8" spellcheck="false" :placeholder="t('imp.paste')"
          class="mt-3 w-full rounded-xl border border-line bg-surface p-3 font-mono text-xs focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary/30" @input="fileName = ''"></textarea>
        <p class="mt-1 text-xs text-ink/60">{{ t('imp.limit', { n: num(MAX_ROWS) }) }}</p>
        <p v-if="error" role="alert" class="mt-3 text-sm font-medium text-danger">{{ error }}</p>
        <div class="mt-5 flex justify-end gap-2">
          <button type="button" class="btn" :disabled="busy" @click="emit('close')">{{ t('action.cancel') }}</button>
          <button type="button" class="btn btn-primary" :disabled="busy || !text.trim()" @click="check">{{ busy ? t('imp.checking') : t('imp.check') }}</button>
        </div>
      </template>

      <template v-else>
        <ul class="mt-3 flex flex-wrap gap-2 text-sm" :aria-label="t('imp.summary')">
          <li class="rounded-lg bg-primary/10 px-3 py-1.5 font-semibold text-primary">{{ t('imp.willChange', { n: num(counts.change) }) }}</li>
          <li class="rounded-lg bg-secondary/50 px-3 py-1.5">{{ t('imp.same', { n: num(counts.same) }) }}</li>
          <li v-if="counts.missing" class="rounded-lg bg-warning/10 px-3 py-1.5 text-warning">{{ t('imp.missingCount', { n: num(counts.missing) }) }}</li>
          <li v-if="counts.error" class="rounded-lg bg-danger-soft px-3 py-1.5 text-danger">{{ t('imp.errorCount', { n: num(counts.error) }) }}</li>
          <li v-if="counts.below" class="rounded-lg bg-warning/10 px-3 py-1.5 text-warning">{{ t('imp.belowCount', { n: num(counts.below) }) }}</li>
        </ul>
        <p v-if="result.tooMany" class="mt-2 text-sm font-medium text-warning">{{ t('imp.tooMany', { n: num(MAX_ROWS) }) }}</p>
        <p v-if="counts.missing || counts.error" class="mt-2 text-xs text-ink/60">{{ t('imp.skipNote') }}</p>

        <div class="mt-3 max-h-[50vh] overflow-auto rounded-xl border border-line">
          <table class="w-full min-w-[44rem] text-sm">
            <thead class="sticky top-0 bg-surface text-left text-xs font-semibold text-ink/60">
              <tr><th class="px-3 py-2">{{ t('imp.line') }}</th><th class="px-3 py-2">ISBN</th><th class="px-3 py-2">{{ t('pr.book') }}</th>
                <th class="px-3 py-2 text-right">{{ t('imp.price') }}</th><th class="px-3 py-2 text-right">{{ t('imp.cost') }}</th></tr>
            </thead>
            <tbody>
              <tr v-for="r in shown" :key="r.line" class="border-t border-line/60" :class="r.status === 'same' && 'text-ink/50'">
                <td class="px-3 py-1.5 tabular-nums text-ink/60">{{ r.line }}</td>
                <td class="whitespace-nowrap px-3 py-1.5 tabular-nums">{{ r.isbn || '–' }}</td>
                <td v-if="r.status === 'error' || r.status === 'missing'" colspan="3" class="px-3 py-1.5 font-medium" :class="r.status === 'error' ? 'text-danger' : 'text-warning'">{{ problem(r) }}</td>
                <template v-else>
                  <td class="max-w-[16rem] truncate px-3 py-1.5">{{ bookName(r.book) }}<span v-if="r.book.volume_label" class="text-ink/60"> · {{ r.book.volume_label }}</span></td>
                  <td class="whitespace-nowrap px-3 py-1.5 text-right tabular-nums">
                    <template v-if="r.newPrice"><span class="text-ink/50">{{ r.book.price == null ? '–' : baht(r.book.price) }} →</span> <strong>{{ baht(r.price) }}</strong></template>
                    <template v-else>{{ r.book.price == null ? '–' : baht(r.book.price) }}</template>
                    <span v-if="r.belowCost && r.status === 'change'" class="block text-xs font-medium text-warning">{{ t('pr.belowCost') }}</span>
                  </td>
                  <td class="whitespace-nowrap px-3 py-1.5 text-right tabular-nums">
                    <template v-if="r.newCost"><span class="text-ink/50">{{ r.book.cost == null ? '–' : baht(r.book.cost) }} →</span> <strong>{{ baht(r.cost) }}</strong></template>
                    <template v-else>{{ r.book.cost == null ? '–' : baht(r.book.cost) }}</template>
                  </td>
                </template>
              </tr>
            </tbody>
          </table>
        </div>
        <p v-if="rows.length > SHOWN" class="mt-2 text-xs text-ink/60">{{ t('imp.more', { shown: num(SHOWN), n: num(rows.length - SHOWN) }) }}</p>

        <p v-if="step === 'saving'" role="status" class="mt-3 text-sm font-medium">{{ t('imp.saving', { done: num(progress.done), total: num(progress.total) }) }}</p>
        <p v-if="error" role="alert" class="mt-3 text-sm font-medium text-danger">{{ error }}</p>
        <div class="mt-5 flex flex-wrap justify-end gap-2">
          <button type="button" class="btn" :disabled="step === 'saving'" @click="step = 'input'; error = ''">{{ t('imp.back') }}</button>
          <button type="button" class="btn btn-primary" :disabled="step === 'saving' || !counts.change" @click="save"><Icon name="check" :size="16" />{{ t('imp.save', { n: num(counts.change) }) }}</button>
        </div>
      </template>
    </div>
  </Modal>
</template>
