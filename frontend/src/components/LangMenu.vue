<script setup>
import { flags } from '@/utils/icons.js'
import { getLang, setLang, t } from '@/i18n'

// Language switch: a pill track where the current language sits in a raised white pill.
// It is a radio group: ← → move between languages, the choice applies at once.
const langs = [['th', 'ไทย', 'ภาษาไทย'], ['en', 'EN', 'English'], ['ja', '日本語', '日本語']]

function move(event, step) {
  const at = langs.findIndex(([code]) => code === getLang())
  const [code] = langs[(at + step + langs.length) % langs.length]
  setLang(code)
  event.currentTarget.querySelector(`[data-lang="${code}"]`)?.focus()
}
</script>

<template>
  <div role="radiogroup" :aria-label="t('lang.label')" class="lang-track inline-flex h-10 items-center gap-0.5 rounded-full p-1"
    @keydown.right.prevent="move($event, 1)" @keydown.left.prevent="move($event, -1)">
    <button v-for="[code, short, full] in langs" :key="code" type="button" role="radio" :data-lang="code"
      :aria-checked="code === getLang()" :aria-label="full" :tabindex="code === getLang() ? 0 : -1"
      class="flex h-8 min-w-12 items-center gap-1.5 rounded-full px-3 text-sm transition focus-visible:ring-2 focus-visible:ring-primary"
      :class="code === getLang() ? 'lang-active font-bold text-primary' : 'font-medium text-muted hover:text-ink'"
      @click="setLang(code)">
      <span aria-hidden="true" class="block h-3 w-[18px] shrink-0 overflow-hidden rounded-[3px] ring-1 ring-line" v-html="flags[code]"></span>{{ short }}
    </button>
  </div>
</template>

<style scoped>
.lang-track { background: color-mix(in srgb, var(--color-ink) 6%, var(--color-surface)); }
.lang-active { background: var(--color-surface); box-shadow: 0 1px 3px rgb(15 23 42 / 12%), 0 1px 2px rgb(15 23 42 / 8%); }
</style>
