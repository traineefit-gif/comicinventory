<script setup>
import MainLayout from '@/layouts/MainLayout.vue'
</script>

<template>
  <MainLayout>
    <!-- keyed by path so /books and /cards (same component) start fresh -->
    <RouterView :key="$route.path" />
  </MainLayout>
</template>
