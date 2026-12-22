<script setup>
import { computed } from 'vue'
import { t } from '@/i18n'
import { localized } from '@/utils/lang.js'
import ActionMenu from '@/components/ActionMenu.vue'
import Cover from '@/components/Cover.vue'
import Icon from '@/components/Icon.vue'
import StatusBadge from '@/components/StatusBadge.vue'
import StockQuantity from '@/components/items/StockQuantity.vue'
import { STOCK_STATUS } from '@/utils/stockStatus.js'

// One book or card, as a grid tile or a list row. withDetail adds the "view details" button.
const props = defineProps({ item: Object, view: String, kind: { type: String, default: 'books' }, withDetail: Boolean, compact: Boolean })
defineEmits(['detail', 'delete'])
const title = computed(() => localized(props.item, 'title'))
const name = computed(() => title.value + (props.item.volume != null ? ` · ${t('book.volume')} ${props.item.volume}` : ''))
const ratio = computed(() => (props.kind === 'cards' ? 'aspect-[5/7]' : 'aspect-[3/4]'))
const unit = computed(() => t(props.kind === 'cards' ? 'unit.cards' : 'unit.books'))
const bookVolume = computed(() => props.item.volume_label || props.item.volume)
const categories = computed(() => (props.item.categories ?? []).filter(Boolean).join(' · '))
const stock = computed(() => STOCK_STATUS[props.item.status] ?? STOCK_STATUS.not_counted)
</script>

<template>
  <article v-if="view === 'list'" class="card card-hover flex items-center gap-4 p-3">
    <Cover :src="item.cover_url" :title="title" :volume="item.volume" :kind="kind" class="h-20 w-14 shrink-0 rounded-lg" />
    <div class="min-w-0 flex-1 space-y-1.5">
      <h3 class="truncate font-semibold" :title="name">{{ name }}</h3>
      <div v-if="kind === 'cards'"><p class="truncate text-xs text-ink/70">{{ item.subtitle }}</p></div>
      <div class="flex flex-wrap items-center gap-3 sm:hidden">
        <StatusBadge :status="item.status" />
        <StockQuantity :quantity="item.quantity" :status="item.status" :unit="unit" />
      </div>
    </div>
    <div class="hidden items-center gap-4 sm:flex">
      <StatusBadge :status="item.status" />
      <StockQuantity :quantity="item.quantity" :status="item.status" :unit="unit" />
    </div>
    <button v-if="withDetail" type="button" class="btn hidden !min-h-9 whitespace-nowrap !px-2 !text-[13px] sm:inline-flex" @click="$emit('detail', item)">{{ t('action.detail') }}<Icon name="chevronRight" :size="14" /></button>
    <ActionMenu for-staff @delete="$emit('delete', item)" />
  </article>

  <article v-else-if="kind === 'books'" class="book-tile card card-hover flex min-w-0 flex-col rounded-[20px] border border-line/70 p-2 sm:p-2.5">
    <div class="relative">
      <Cover :src="item.cover_url" :title="title" :volume="bookVolume" class="aspect-square w-full rounded-xl" />
      <span class="absolute right-1.5 top-1.5 inline-flex items-center gap-1 rounded-full px-2 py-1 text-[11px] font-semibold text-white sm:text-xs" :class="stock.fill">
        <span v-if="item.status === 'in_stock'" class="grid size-4 place-items-center rounded-full bg-white/25" aria-hidden="true"><Icon name="check" :size="12" :sw="2.5" /></span>
        {{ t(stock.label) }}
      </span>
    </div>
    <div class="flex flex-1 flex-col px-1 pb-0.5 pt-2">
      <h3 class="line-clamp-2 break-words text-sm font-bold leading-snug sm:text-base" :title="title">{{ title }}</h3>
      <p v-if="bookVolume != null || categories" class="mb-1 flex min-w-0 items-center gap-1.5 pt-1 text-xs text-ink/65" :title="categories || undefined">
        <Icon name="book" :size="15" class="shrink-0" aria-hidden="true" />
        <span class="truncate">{{ bookVolume == null ? '' : t('book.tileVolume', { n: bookVolume }) }}<template v-if="bookVolume != null && categories"> · </template>{{ categories }}</span>
      </p>
      <div class="mt-auto pt-2">
        <div class="mb-2 flex flex-wrap items-center gap-x-1.5 gap-y-1 border-t border-line pt-2 text-xs text-ink/70 sm:gap-x-2">
          <Icon name="book" :size="16" class="shrink-0" aria-hidden="true" />
          <span>{{ t('book.tileQuantity') }}</span>
          <span class="stock-amount rounded-full px-2 py-0.5 font-bold" :class="stock.outline" :data-status="item.quantity == null ? 'not_counted' : item.status">
            <template v-if="item.quantity != null"><span class="text-base tabular-nums">{{ item.quantity }}</span> {{ unit }}</template>
            <template v-else>{{ t('status.notCounted') }}</template>
          </span>
        </div>
        <div class="flex items-center gap-1">
          <button v-if="withDetail" type="button" class="btn min-w-0 flex-1 gap-1 !min-h-9 !rounded-full !border-transparent !bg-secondary !px-1.5 !text-xs !text-primary sm:!text-sm" @click="$emit('detail', item)">
            {{ t('action.detail') }}<Icon name="chevronRight" :size="14" class="shrink-0" />
          </button>
          <ActionMenu for-staff class="shrink-0 border-l border-line" @delete="$emit('delete', item)" />
        </div>
      </div>
    </div>
  </article>

  <article v-else class="card card-hover flex min-w-0 flex-col" :class="compact ? 'border border-line/70 p-1.5' : 'p-2'">
    <div class="relative">
      <Cover :src="item.cover_url" :title="title" :volume="item.volume" :kind="kind" class="w-full rounded-xl" :class="ratio" />
      <span class="absolute right-2 top-2"><StatusBadge :status="item.status" /></span>
    </div>
    <div class="flex flex-1 flex-col px-1.5 pb-1" :class="compact ? 'gap-1 pt-2' : 'gap-2 pt-3'">
      <h3 class="line-clamp-2 text-sm font-semibold leading-snug" :title="name">{{ name }}</h3>
      <p v-if="kind === 'cards'" class="truncate text-xs text-ink/70">{{ item.subtitle }}</p>
      <template v-if="withDetail">
        <StockQuantity class="mt-auto pt-1" :quantity="item.quantity" :status="item.status" :unit="unit" />
        <div class="flex items-center gap-1">
          <button type="button" class="btn whitespace-nowrap !px-2" :class="compact ? 'mr-auto !min-h-8 !border-transparent !bg-secondary !text-xs !text-primary' : '!min-h-9 flex-1 !text-[13px]'" @click="$emit('detail', item)">{{ t('action.detail') }}<Icon v-if="!compact" name="chevronRight" :size="14" /></button>
          <ActionMenu for-staff @delete="$emit('delete', item)" />
        </div>
      </template>
      <div v-else class="mt-auto flex items-center justify-between pt-1">
        <StockQuantity :quantity="item.quantity" :status="item.status" :unit="unit" />
        <ActionMenu for-staff @delete="$emit('delete', item)" />
      </div>
    </div>
  </article>
</template>
