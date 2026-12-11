<script setup>
defineProps({ label: String })
</script>

<template>
  <div class="flex justify-between gap-4 border-b border-line py-2 text-sm">
    <dt class="shrink-0 text-ink/70">{{ label }}</dt>
    <dd class="text-right font-semibold"><slot /></dd>
  </div>
</template>
