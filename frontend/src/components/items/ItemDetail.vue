<script setup>
import { computed } from 'vue'
import { baht } from '@/utils/format.js'
import { t } from '@/i18n'
import { localized } from '@/utils/lang.js'
import Cover from '@/components/Cover.vue'
import DetailRow from '@/components/DetailRow.vue'
import Modal from '@/components/Modal.vue'
import StatusBadge from '@/components/StatusBadge.vue'

const props = defineProps({ item: Object, kind: { type: String, default: 'books' } })
defineEmits(['close'])
const title = computed(() => localized(props.item, 'title'))
const author = computed(() => localized(props.item, 'author'))
const name = computed(() => title.value + (props.item.volume != null ? ` · ${t('book.volume')} ${props.item.volume}` : ''))
const unit = computed(() => t(props.kind === 'cards' ? 'unit.cards' : 'unit.books'))
</script>

<template>
  <Modal width="max-w-lg" @close="$emit('close')">
    <div class="p-5">
      <div class="flex gap-4">
        <Cover :src="item.cover_url" :title="title" :volume="item.volume" :kind="kind" class="w-32 shrink-0 rounded-xl" :class="kind === 'cards' ? 'aspect-[5/7]' : 'aspect-[3/4]'" />
        <div class="min-w-0 flex-1 space-y-2">
          <h2 id="dlg-title" class="text-lg font-bold">{{ name }}</h2>
          <StatusBadge :status="item.status" />
          <p v-if="kind === 'cards'" class="truncate text-xs text-ink/70">{{ item.subtitle }}</p>
        </div>
      </div>
      <dl class="mt-4">
        <DetailRow v-if="item.isbn" :label="t('detail.isbn')">{{ item.isbn }}</DetailRow>
        <DetailRow v-if="kind === 'books'" :label="t('detail.title')">{{ title }}</DetailRow>
        <DetailRow v-if="author" :label="t('detail.author')">{{ author }}</DetailRow>
        <DetailRow v-if="item.publisher" :label="t('detail.publisher')">{{ item.publisher }}</DetailRow>
        <DetailRow :label="t('detail.location')">{{ item.location_code || t('detail.noLocation') }}</DetailRow>
        <DetailRow v-if="item.price != null" :label="t('detail.price')">{{ baht(item.price) }}</DetailRow>
        <DetailRow :label="t('detail.quantity')">{{ item.quantity ?? '–' }} {{ unit }}</DetailRow>
      </dl>
      <div class="mt-5 flex justify-end"><button type="button" class="btn btn-primary" data-autofocus @click="$emit('close')">{{ t('action.close') }}</button></div>
    </div>
  </Modal>
</template>
