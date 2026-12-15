// Some browser profiles allow cookies but block or limit Web Storage.
const fallback = new Map()

export function preference(key) {
  if (fallback.has(key)) return fallback.get(key)
  try { return localStorage.getItem(key) } catch { return null }
}

export function setPreference(key, value) {
  try {
    if (value == null) localStorage.removeItem(key)
    else localStorage.setItem(key, value)
    fallback.delete(key)
  } catch {
    fallback.set(key, value)
  }
}
