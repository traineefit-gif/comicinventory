import { onBeforeUnmount, ref, watch } from 'vue'

const reduced = () => typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches

// A number that eases from its last value to the new one (requestAnimationFrame, no timers).
// The real value is always the target: callers keep showing it to screen readers and while it runs.
export function useCountUp(source, duration = 450) {
  const shown = ref(source() ?? null)
  let frame = 0
  const stop = () => { cancelAnimationFrame(frame); frame = 0 }
  watch(source, (to, from) => {
    stop()
    if (to == null || reduced() || document.hidden) { shown.value = to ?? null; return }
    const start = Number(from ?? 0) || 0
    if (start === to) { shown.value = to; return }
    const began = performance.now()
    const step = (now) => {
      const k = Math.min(1, (now - began) / duration)
      const eased = 1 - (1 - k) ** 3
      shown.value = k === 1 ? to : Math.round(start + (to - start) * eased)
      frame = k === 1 ? 0 : requestAnimationFrame(step)
    }
    frame = requestAnimationFrame(step)
  })
  onBeforeUnmount(stop)
  return shown
}
