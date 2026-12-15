<script setup>
import CardPricePanel from '@/components/CardPricePanel.vue'
import PageBanner from '@/components/PageBanner.vue'
import { t } from '@/i18n'
</script>

<template>
  <PageBanner icon="search" :title="t('nav.cardPrices')" :subtitle="t('cp.subtitle')" />
  <CardPricePanel />
</template>
