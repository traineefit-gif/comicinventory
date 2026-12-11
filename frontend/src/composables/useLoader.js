import { onBeforeUnmount, ref, shallowRef } from 'vue'

// Runs fn(signal) and keeps status ('loading' | 'ok' | 'error') and data.
// A newer load() aborts the older one; the last good data stays while reloading.
export function useLoader(fn) {
  const status = ref('loading')
  const data = shallowRef(null)
  let ctrl = null
  let timer = null

  function load(delay = 0) {
    clearTimeout(timer)
    ctrl?.abort()
    ctrl = new AbortController()
    const { signal } = ctrl
    status.value = 'loading'
    timer = setTimeout(async () => {
      try {
        const result = await fn(signal)
        if (signal.aborted) return
        data.value = result
        status.value = 'ok'
      } catch (e) {
        if (e.name === 'AbortError' || signal.aborted) return
        data.value = null
        status.value = 'error'
      }
    }, delay)
  }

  onBeforeUnmount(() => { clearTimeout(timer); ctrl?.abort() })
  return { status, data, load }
}
