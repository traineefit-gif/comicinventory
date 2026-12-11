import { onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { api } from '@/api'
import { search } from '@/stores/search.js'

// Results for the top search box on the card pages: { found, state: 'idle' | 'loading' | 'ok' }
export function useCardSearch() {
  const found = ref([])
  const state = ref('idle')
  let timer = null, ctrl = null
  function run() {
    clearTimeout(timer); ctrl?.abort()
    const q = search.value.trim()
    if (!q) { found.value = []; state.value = 'idle'; return }
    state.value = 'loading'
    timer = setTimeout(() => {
      ctrl = new AbortController()
      api.list('cards', { search: q, sort: 'title', page: 1, limit: 6 }, ctrl.signal)
        .then((r) => { found.value = r.items ?? []; state.value = 'ok' })
        .catch((e) => { if (e.name !== 'AbortError') { found.value = []; state.value = 'ok' } })
    }, 250)
  }
  watch(search, run)
  onMounted(() => { if (search.value) run() })
  onBeforeUnmount(() => { clearTimeout(timer); ctrl?.abort() })
  const reset = () => { search.value = ''; found.value = []; state.value = 'idle' }
  return { found, state, reset, focus: () => document.getElementById('search')?.focus() }
}
