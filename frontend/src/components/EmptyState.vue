<script setup>
import { t } from '@/i18n'
import StateBox from '@/components/StateBox.vue'

defineProps({ searching: Boolean })
defineEmits(['clear'])
</script>

<template>
  <StateBox v-if="searching" icon="search" :title="t('state.noResultTitle')" :body="t('state.noResultBody')">
    <button type="button" class="btn mt-3" @click="$emit('clear')">{{ t('action.clear') }}</button>
  </StateBox>
  <StateBox v-else icon="book" :title="t('state.emptyTitle')" :body="t('state.emptyBody')" />
</template>
