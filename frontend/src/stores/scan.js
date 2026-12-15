import { onBeforeUnmount, onMounted, shallowRef } from 'vue'

// Pages register a handler here when the header scanner should use a page-specific workflow.
// Without a handler, MainLayout searches for the scanned code. books enables the ISBN-only scanner.
export const scanTarget = shallowRef(null)

export function useScanButton(onDetect, { books = true } = {}) {
  const me = { onDetect, books }
  onMounted(() => { scanTarget.value = me })
  onBeforeUnmount(() => { if (scanTarget.value === me) scanTarget.value = null })
}
