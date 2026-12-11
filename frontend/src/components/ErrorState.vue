<script setup>
import { t } from '@/i18n'
import StateBox from '@/components/StateBox.vue'

defineEmits(['retry'])
</script>

<template>
  <div role="alert">
    <StateBox icon="alert" :title="t('state.errorTitle')" :body="t('state.errorBody')">
      <button type="button" class="btn btn-primary mt-3" @click="$emit('retry')">{{ t('action.retry') }}</button>
    </StateBox>
  </div>
</template>
