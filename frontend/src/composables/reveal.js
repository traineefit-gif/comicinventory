// v-reveal: list items fade up as they scroll into view, a few at a time.
// Only items that start below the fold are hidden, so nothing already on screen waits;
// with reduced motion, or without IntersectionObserver, the directive does nothing.
const STAGGER = 40
const MAX_DELAY = 200
let observer
let batch = 0

function getObserver() {
  if (observer) return observer
  observer = new IntersectionObserver((entries) => {
    batch = 0
    for (const entry of entries) {
      if (!entry.isIntersecting) continue
      const el = entry.target
      el.style.setProperty('--reveal-delay', Math.min(batch++ * STAGGER, MAX_DELAY) + 'ms')
      el.classList.add('is-in')
      observer.unobserve(el)
      el.addEventListener('transitionend', () => { el.classList.remove('reveal', 'is-in'); el.style.removeProperty('--reveal-delay') }, { once: true })
    }
  }, { rootMargin: '0px 0px -40px 0px' })
  return observer
}

const skip = () => typeof IntersectionObserver !== 'function' || matchMedia('(prefers-reduced-motion: reduce)').matches

export const vReveal = {
  mounted(el) {
    if (skip()) return
    // on screen now (or above): show at once
    if (el.getBoundingClientRect().top < window.innerHeight) return
    el.classList.add('reveal')
    getObserver().observe(el)
  },
  beforeUnmount(el) {
    observer?.unobserve(el)
  },
}
