<script setup>
import Icon from '@/components/Icon.vue'

defineProps({ icon: String, title: String, subtitle: String })
</script>

<template>
  <section class="relative overflow-hidden rounded-2xl px-5 py-4 shadow-[var(--shadow-card)] sm:px-6" style="background:#dbeafe">
    <img src="/img/hero.png" alt="" aria-hidden="true" class="absolute inset-0 h-full w-full object-cover" style="object-position:50% 85%">
    <img src="/img/hero-dark.png" alt="" aria-hidden="true" class="hero-dark absolute inset-0 h-full w-full object-cover" style="object-position:50% 85%">
    <div aria-hidden="true" class="hero-light absolute inset-0" style="background:linear-gradient(90deg,rgba(255,255,255,.92) 0%,rgba(255,255,255,.75) 45%,rgba(255,255,255,.1) 85%)"></div>
    <div aria-hidden="true" class="hero-dark absolute inset-0" style="background:linear-gradient(90deg,rgba(11,18,32,.85) 0%,rgba(11,18,32,.6) 45%,rgba(11,18,32,.1) 85%)"></div>
    <div class="relative flex items-center gap-3">
      <span v-if="icon" class="flex size-11 shrink-0 items-center justify-center rounded-xl bg-primary text-white"><Icon :name="icon" :size="22" /></span>
      <div class="min-w-0">
        <h1 v-if="icon" class="text-xl font-bold sm:text-2xl">{{ title }}</h1>
        <h2 v-else class="text-lg font-bold sm:text-xl">{{ title }}</h2>
        <p class="mt-0.5 text-sm text-ink/75">{{ subtitle }}</p>
      </div>
    </div>
  </section>
</template>
