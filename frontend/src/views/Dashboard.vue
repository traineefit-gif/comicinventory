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
// "Stock total" = books whose stock has been counted, so the four cards add up (uncounted books live on the stock count page).
const books = computed(() => {
  const b = stats.data.value?.books
  return b && { ...b, counted: b.total - (b.not_counted ?? 0) }
})
const metrics = [
  { tone: 'primary', field: 'counted', label: 'stat.stockTotal', filter: 'all' },
  { tone: 'success', field: 'in_stock', label: 'stat.in', filter: 'in_stock' },
  { tone: 'warning', field: 'low_stock', label: 'stat.low', filter: 'low_stock' },
  { tone: 'danger', field: 'out_of_stock', label: 'stat.out', filter: 'out_of_stock' },
]
</script>

<template>
  <section class="dashboard-hero relative flex min-h-44 items-center overflow-hidden rounded-2xl px-5 py-6 shadow-[var(--shadow-card)] sm:min-h-48 sm:px-9">
    <img src="/img/hero.png" alt="" fetchpriority="high" class="dashboard-hero-art absolute inset-0 h-full w-full object-cover">
    <img src="/img/hero-dark.png" alt="" class="hero-dark dashboard-hero-art absolute inset-0 h-full w-full object-cover">
    <div aria-hidden="true" class="hero-light dashboard-hero-light absolute inset-0"></div>
    <div aria-hidden="true" class="hero-dark dashboard-hero-dark absolute inset-0"></div>
    <div class="relative max-w-[66%] sm:max-w-xl">
      <p class="text-sm font-bold text-ink sm:text-base">{{ t('dash.library') }}</p>
      <h1 class="mt-1 text-[clamp(1.65rem,4.3vw,3.6rem)] leading-tight font-bold italic tracking-tight" style="font-family:Poppins,sans-serif">Comic <span class="text-primary">Inventory</span></h1>
      <p class="mt-1.5 text-xs font-medium text-ink/85 sm:text-sm">{{ t('hero.sub') }}</p>
      <div aria-hidden="true" class="mt-3 h-1 w-12 rounded-full bg-primary"></div>
    </div>
  </section>
  <div class="grid grid-cols-2 gap-2.5 lg:grid-cols-4">
    <StatCard v-for="metric in metrics" :key="metric.field" compact :tone="metric.tone" :label="t(metric.label)"
      :value="books?.[metric.field]" :unit="t('unit.items')" :loading="loading"
      :to="metric.filter === 'all' ? '/books' : '/books?status=' + metric.filter" />
  </div>
  <Collection kind="books" :limit="5" :paginated="false" @changed="stats.load()" />
  <Collection kind="cards" :limit="5" :paginated="false" @changed="stats.load()" />
</template>

<style scoped>
.dashboard-hero { background: #bde0ff; }
.dashboard-hero-art { object-position: center 78%; }
.dashboard-hero-light { background: linear-gradient(90deg, #d9edff 0%, #e0f1ffd9 34%, transparent 76%); }
.dashboard-hero-dark { background: linear-gradient(90deg, #101b34 0%, #101b34d9 34%, #101b3440 80%); }
@media (width < 640px) {
  .dashboard-hero-art { object-position: 64% 78%; }
  .dashboard-hero-light { background: linear-gradient(90deg, #e2f2ff 0%, #e2f2ffd9 49%, transparent 95%); }
}
</style>
