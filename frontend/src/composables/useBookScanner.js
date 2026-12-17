import { onMounted, onBeforeUnmount } from 'vue'

export { ISBN_RE, normIsbn } from '@/utils/bookCode.js'

// Keyboard scanners finish with Enter. Never intercept normal form input.
export function useBookScanner(scan) {
  let buffer = '', lastKey = 0
  function onKey(e) {
    if (e.ctrlKey || e.metaKey || e.altKey || /^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName) || e.target.isContentEditable) return
    const now = Date.now()
    if (now - lastKey > 300) buffer = ''
    lastKey = now
    if (e.key === 'Enter') {
      if (buffer) {
        e.preventDefault()
        scan(buffer)
      }
      buffer = ''
    } else if (/^[0-9xX]$/.test(e.key)) buffer += e.key
  }
  onMounted(() => document.addEventListener('keydown', onKey))
  onBeforeUnmount(() => document.removeEventListener('keydown', onKey))
}
