// Finds the inventory books a Shopee order line refers to.
// Shopee listing names carry the series title (Japanese, English and/or Thai) and often a volume range,
// e.g. "[มังงะภาษาญี่ปุ่น,สภาพดี] Amaama to Inazuma / เมนูกรุ่น อุ่นไอรัก / 甘々と稲妻 เล่ม : 1-2,4-7",
// and the chosen option names one volume ("เล่ม 4"). There is no SKU, so matching is by title.

// lower case, full-width -> half-width, no spaces or punctuation
export const normTitle = (s) => String(s ?? '').normalize('NFKC').toLowerCase().replace(/[\s\p{P}\p{S}]+/gu, '')

// "1-2,4-7" -> [1,2,4,5,6,7]; at most 300 volumes
function expand(list) {
  const out = []
  for (const part of list.split(/[,，、]/)) {
    const m = part.trim().match(/^(\d{1,4})(?:\s*[-~〜–]\s*(\d{1,4}))?$/)
    if (!m) continue
    const a = Number(m[1])
    const b = m[2] ? Number(m[2]) : a
    if (b < a || b - a > 300) continue
    for (let v = a; v <= b && out.length < 300; v++) out.push(v)
  }
  return out
}

// Volumes of one order line: the option wins ("เล่ม 4", "Set. 1-6"); otherwise the range in the name.
// null when the line does not say (a single-volume book, or a box of random books).
export function volumesOf(name, option) {
  const pick = (s) => {
    const m = String(s ?? '').match(/(?:เล่ม|set\.?|vol\.?)\s*:?\s*(\d{1,4}(?:\s*[-~〜–,，、]\s*\d{1,4})*)/i)
    return m ? expand(m[1]) : []
  }
  const fromOption = pick(option)
  if (fromOption.length) return fromOption
  const fromName = pick(name)
  return fromName.length ? fromName : null
}

const volumeNumber = (label) => {
  const m = String(label ?? '').match(/\d+/)
  return m ? Number(m[0]) : null
}

// Short titles ("One", "ナナ") would match inside unrelated names; Latin-only keys need a little more length.
const usableKey = (k) => k.length >= (/^[a-z0-9]+$/.test(k) ? 4 : 3)

// sets: [{ id, title_jp, title_en, title_th, books? }] -> lookup used by matchSet
export function titleIndex(sets) {
  const keys = []
  for (const s of sets) {
    for (const t of new Set([s.title_jp, s.title_en, s.title_th].map(normTitle))) {
      if (usableKey(t)) keys.push([t, s])
    }
  }
  return keys
}

// The series an order line belongs to, or null. Card listings are not books.
// Many series share a title ("Detective Conan" is on the main series and on each movie book), so the series
// whose titles cover most of the listing name wins; on a tie, the one with more books (the main series).
export function matchSet(name, index) {
  if (/การ์ด|pok[eé]mon card|trading card/i.test(name)) return null
  const n = normTitle(String(name).replace(/^\s*\[[^\]]*\]/, '')) // drop the "[มังงะภาษาญี่ปุ่น,สภาพดี]" tag
  const score = new Map()
  for (const [k, s] of index) if (n.includes(k)) score.set(s, (score.get(s) ?? 0) + k.length)
  let best = null
  for (const [s, v] of score) {
    const b = best && score.get(best)
    if (!best || v > b || (v === b && Number(s.books ?? 0) > Number(best.books ?? 0))) best = s
  }
  return best
}

// books of the set: [{ id, volume_label, ... }]. Returns the books named by the line's volumes,
// the volumes asked for that are not in the inventory, and whether the line named volumes at all.
export function pickBooks(books, volumes) {
  if (!volumes) return { books: books.length === 1 ? books : [], missing: [], volumes: null }
  const byVolume = new Map()
  for (const b of books) {
    const v = volumeNumber(b.volume_label)
    if (v != null && !byVolume.has(v)) byVolume.set(v, b)
  }
  return {
    books: volumes.filter((v) => byVolume.has(v)).map((v) => byVolume.get(v)),
    missing: volumes.filter((v) => !byVolume.has(v)),
    volumes,
  }
}
