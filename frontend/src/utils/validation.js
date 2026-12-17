export function validPrice(value, max = 99999999.99) {
  if (typeof value !== 'number' && !(typeof value === 'string' && /^\d+(?:\.\d+)?$/.test(value.trim()))) return false
  const n = Number(value)
  return n >= 0 && n <= max && Number(n.toFixed(2)) === n
}

export function validHttpUrl(value) {
  if (typeof value !== 'string') return false
  const url = value.trim()
  if (!url) return true
  try {
    const parsed = new URL(url)
    return url.length <= 2048 && /^https?:\/\/\S+$/i.test(url) && !parsed.username && !parsed.password
  } catch {
    return false
  }
}

export const validCover = validHttpUrl
