import { onMounted, onBeforeUnmount } from 'vue'
import { search } from '@/stores/search.js'
import { useScanButton } from '@/stores/scan.js'
import { ISBN_RE, normIsbn } from '@/utils/bookCode.js'

export { ISBN_RE, normIsbn } from '@/utils/bookCode.js'

// Keyboard scanners finish with Enter. Never intercept normal form input.
export function useBookScanner(scan, { submitSearch = true, clearSearch = true } = {}) {
  useScanButton(scan)
  let buffer = '', lastKey = 0, input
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
  function onSearchKey(e) {
    if (e.key !== 'Enter') return
    const isbn = normIsbn(e.target.value)
    if (ISBN_RE.test(isbn)) {
      e.preventDefault()
      if (clearSearch) search.value = ''
      scan(isbn)
    }
  }
  onMounted(() => {
    document.addEventListener('keydown', onKey)
    if (submitSearch) {
      input = document.getElementById('search')
      input?.addEventListener('keydown', onSearchKey)
    }
  })
  onBeforeUnmount(() => {
    document.removeEventListener('keydown', onKey)
    input?.removeEventListener('keydown', onSearchKey)
  })
}
