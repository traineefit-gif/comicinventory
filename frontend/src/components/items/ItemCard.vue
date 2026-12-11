<script setup>
import { computed } from 'vue'
import { t } from '@/i18n'
import { localized } from '@/utils/lang.js'
import ActionMenu from '@/components/ActionMenu.vue'
import Cover from '@/components/Cover.vue'
import Icon from '@/components/Icon.vue'
import StatusBadge from '@/components/StatusBadge.vue'

// One book or card, as a grid tile or a list row. withDetail adds the "view details" button.
const props = defineProps({ item: Object, view: String, kind: { type: String, default: 'books' }, withDetail: Boolean })
defineEmits(['detail', 'delete'])
const title = computed(() => localized(props.item, 'title'))
const name = computed(() => title.value + (props.item.volume != null ? ` · ${t('book.volume')} ${props.item.volume}` : ''))
const ratio = computed(() => (props.kind === 'cards' ? 'aspect-[5/7]' : 'aspect-[3/4]'))
const unit = computed(() => t(props.kind === 'cards' ? 'unit.cards' : 'unit.books'))
</script>

<template>
  <article v-if="view === 'list'" class="card card-hover flex items-center gap-4 p-3">
    <Cover :src="item.cover_url" :title="title" :volume="item.volume" :kind="kind" class="h-20 w-14 shrink-0 rounded-lg" />
    <div class="min-w-0 flex-1 space-y-1.5">
      <h3 class="truncate font-semibold" :title="name">{{ name }}</h3>
      <div v-if="kind === 'cards'"><p class="truncate text-xs text-ink/70">{{ item.subtitle }}</p></div>
      <div class="flex flex-wrap items-center gap-3 sm:hidden">
        <StatusBadge :status="item.status" />
        <span class="flex items-center gap-1.5 text-sm text-ink/80"><Icon name="box" :size="16" />{{ t('book.remaining') }} {{ item.quantity ?? '–' }} {{ unit }}</span>
      </div>
    </div>
    <div class="hidden items-center gap-4 sm:flex">
      <StatusBadge :status="item.status" />
      <span class="flex items-center gap-1.5 text-sm text-ink/80"><Icon name="box" :size="16" />{{ t('book.remaining') }} {{ item.quantity ?? '–' }} {{ unit }}</span>
    </div>
    <button v-if="withDetail" type="button" class="btn hidden !min-h-9 whitespace-nowrap !px-2 !text-[13px] sm:inline-flex" @click="$emit('detail', item)">{{ t('action.detail') }}<Icon name="chevronRight" :size="14" /></button>
    <ActionMenu @delete="$emit('delete', item)" />
  </article>

  <article v-else class="card card-hover flex flex-col p-2">
    <div class="relative">
      <Cover :src="item.cover_url" :title="title" :volume="item.volume" :kind="kind" class="w-full rounded-xl" :class="ratio" />
      <span class="absolute right-2 top-2"><StatusBadge :status="item.status" /></span>
    </div>
    <div class="flex flex-1 flex-col gap-2 px-1.5 pb-1 pt-3">
      <h3 class="line-clamp-2 text-sm font-semibold leading-snug" :title="name">{{ name }}</h3>
      <p v-if="kind === 'cards'" class="truncate text-xs text-ink/70">{{ item.subtitle }}</p>
      <template v-if="withDetail">
        <div class="mt-auto pt-1"><span class="flex items-center gap-1.5 text-sm text-ink/80"><Icon name="box" :size="16" />{{ t('book.remaining') }} {{ item.quantity ?? '–' }} {{ unit }}</span></div>
        <div class="flex items-center gap-1">
          <button type="button" class="btn !min-h-9 flex-1 whitespace-nowrap !px-2 !text-[13px]" @click="$emit('detail', item)">{{ t('action.detail') }}<Icon name="chevronRight" :size="14" /></button>
          <ActionMenu @delete="$emit('delete', item)" />
        </div>
      </template>
      <div v-else class="mt-auto flex items-center justify-between pt-1">
        <span class="flex items-center gap-1.5 text-sm text-ink/80"><Icon name="box" :size="16" />{{ t('book.remaining') }} {{ item.quantity ?? '–' }} {{ unit }}</span>
        <ActionMenu @delete="$emit('delete', item)" />
      </div>
    </div>
  </article>
</template>
