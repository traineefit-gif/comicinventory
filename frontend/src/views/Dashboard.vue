<script setup>
import { computed } from 'vue'
import { api } from '@/api'
import { t } from '@/i18n'
import { useLoader } from '@/composables/useLoader.js'
import StatCard from '@/components/StatCard.vue'
import Collection from '@/views/Collection.vue'

const stats = useLoader((signal) => api.summary(signal))
stats.load()

const loading = computed(() => stats.status.value === 'loading')
const d = computed(() => stats.data.value)
// totals cover books and cards together; the small line shows the split
const sum = (k) => (d.value ? (d.value.books?.[k] ?? 0) + (d.value.cards?.[k] ?? 0) : null)
const split = (k) => (d.value ? `${t('sum.books')} ${(d.value.books?.[k] ?? 0).toLocaleString()} · ${t('sum.cards')} ${(d.value.cards?.[k] ?? 0).toLocaleString()}` : '')
</script>

<template>
  <section class="relative overflow-hidden rounded-3xl px-6 py-8 shadow-[var(--shadow-card)] sm:min-h-[220px] sm:px-10 sm:py-12" style="background:linear-gradient(120deg,#dbeafe 0%,#eff6ff 55%,#fff 100%)">
    <img src="/img/hero.png" alt="" aria-hidden="true" class="absolute inset-0 h-full w-full object-cover" style="object-position:50% 78%">
    <img src="/img/hero-dark.png" alt="" aria-hidden="true" class="hero-dark absolute inset-0 h-full w-full object-cover" style="object-position:50% 78%">
    <div aria-hidden="true" class="hero-light absolute inset-0" style="background:linear-gradient(90deg,rgba(255,255,255,.88) 0%,rgba(255,255,255,.7) 40%,rgba(255,255,255,0) 75%)"></div>
    <div aria-hidden="true" class="hero-dark absolute inset-0" style="background:linear-gradient(90deg,rgba(11,18,32,.8) 0%,rgba(11,18,32,.55) 40%,rgba(11,18,32,0) 75%)"></div>
    <div class="relative max-w-xl">
      <h1 class="text-3xl font-bold italic sm:text-5xl" style="font-family:Poppins,sans-serif">Comic <span class="text-primary">Inventory</span></h1>
      <p class="mt-3 text-base font-medium text-ink/80 sm:text-lg">{{ t('hero.sub') }}</p>
    </div>
  </section>
  <div class="grid grid-cols-1 gap-4 min-[480px]:grid-cols-2 xl:grid-cols-4">
    <StatCard tone="primary" :label="t('stat.total')" :value="sum('total')" :unit="t('unit.items')" :sub="split('total')" :change="d?.total_change_pct" :loading="loading" />
    <StatCard tone="success" :label="t('stat.in')" :value="sum('in_stock')" :unit="t('unit.items')" :sub="split('in_stock')" :change="d?.in_stock_change_pct" :loading="loading" />
    <StatCard tone="warning" :label="t('stat.low')" :value="sum('low_stock')" :unit="t('unit.items')" :sub="split('low_stock')" :loading="loading" />
    <StatCard tone="danger" :label="t('stat.out')" :value="sum('out_of_stock')" :unit="t('unit.items')" :sub="split('out_of_stock')" :loading="loading" />
  </div>
  <Collection kind="books" :limit="5" :paginated="false" @changed="stats.load()" />
  <Collection kind="cards" :limit="5" :paginated="false" @changed="stats.load()" />
</template>
