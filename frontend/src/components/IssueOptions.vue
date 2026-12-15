<script setup>
import Icon from '@/components/Icon.vue'
import { t } from '@/i18n'
import { ISSUE_CHANNELS } from '@/utils/issueChannel.js'

const purpose = defineModel('purpose', { type: String, required: true })
const channel = defineModel('channel', { type: String, required: true })
const purposes = [['sale', 'is.sale', 'box'], ['other', 'is.other', 'dots']]
const channels = [...Object.keys(ISSUE_CHANNELS), '']
</script>

<template>
  <fieldset>
    <legend class="text-sm font-medium">{{ t('is.purpose') }} <span class="text-danger">*</span></legend>
    <div class="mt-1.5 grid grid-cols-2 gap-2">
      <button v-for="[value, label, icon] in purposes" :key="value" type="button"
        :aria-pressed="purpose === value" class="btn !min-h-11 gap-1.5" :class="purpose === value ? 'btn-primary' : ''"
        @click="purpose = value">
        <Icon :name="icon" :size="16" />{{ t(label) }}
      </button>
    </div>
  </fieldset>
  <fieldset>
    <legend class="text-sm font-medium">{{ t('is.channel') }}</legend>
    <div class="mt-1.5 grid grid-cols-2 gap-2 sm:grid-cols-3">
      <button v-for="value in channels" :key="value" type="button" :aria-pressed="channel === value"
        class="btn !min-h-11 gap-1.5"
        :class="[channel === value ? 'btn-primary' : '', value === '' ? 'col-span-2 sm:col-span-1' : '']"
        @click="channel = value">
        {{ value ? ISSUE_CHANNELS[value] : t('is.channelNone') }}
      </button>
    </div>
  </fieldset>
</template>
