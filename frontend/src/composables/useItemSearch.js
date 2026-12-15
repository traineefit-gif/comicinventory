import { ref, watch } from 'vue'
import { api } from '@/api'
import { search } from '@/stores/search.js'

export function useItemSearch(kind) {
  const found = ref([])
  const state = ref('idle')
  watch(search, (value, _, onCleanup) => {
    const q = value.trim()
    found.value = []
    if (!q) { state.value = 'idle'; return }
    state.value = 'loading'
    const ctrl = new AbortController()
    const timer = setTimeout(async () => {
      try {
        const result = await api.list(kind, { search: q, sort: 'title', page: 1, limit: 6 }, ctrl.signal)
        if (!ctrl.signal.aborted) {
          found.value = result.items ?? []
          state.value = 'ok'
        }
      } catch {
        if (!ctrl.signal.aborted) state.value = 'error'
      }
    }, 250)
    onCleanup(() => { clearTimeout(timer); ctrl.abort() })
  }, { immediate: true })
  const reset = () => { search.value = ''; found.value = []; state.value = 'idle' }
  return { found, state, reset, focus: () => document.getElementById('search')?.focus() }
}
