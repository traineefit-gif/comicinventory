import { BOOK_API_ENABLED } from '../config.js'

// Japanese cover prices (yen, before tax) from openBD, many ISBNs in one request. Only the ISBNs leave the server.
// Used to suggest a selling price on the bulk pricing page; nothing is saved from here.
const TTL = 12 * 3600e3
const MAX = 20000
const cache = new Map() // isbn -> { yen, at }  (yen null = openBD has no price)

export const japaneseIsbn = (isbn) => /^(97[89]4\d{9}|4\d{8}[\dX])$/.test(isbn ?? '')

// the list price in an openBD record: PriceType 01 (recommended retail, before tax) first, then any yen price
export function yenOf(record) {
  const prices = record?.onix?.ProductSupply?.SupplyDetail?.Price
  if (!Array.isArray(prices)) return null
  const jpy = prices.filter((p) => !p.CurrencyCode || p.CurrencyCode === 'JPY')
  const p = jpy.find((x) => x.PriceType === '01') ?? jpy[0]
  const yen = Number(p?.PriceAmount)
  return Number.isFinite(yen) && yen > 0 && yen < 1e6 ? Math.round(yen) : null
}

// isbns -> Map(isbn -> yen | null). Books openBD cannot answer for (offline, timeout) are left out, not cached.
export async function coverPrices(isbns, fetcher = fetch) {
  const out = new Map()
  const now = Date.now()
  const ask = []
  for (const isbn of new Set(isbns.filter(japaneseIsbn))) {
    const hit = cache.get(isbn)
    if (hit && now - hit.at < TTL) out.set(isbn, hit.yen)
    else ask.push(isbn)
  }
  if (!ask.length || !BOOK_API_ENABLED) return out
  try {
    const r = await fetcher(`https://api.openbd.jp/v1/get?isbn=${ask.join(',')}`, { signal: AbortSignal.timeout(6000) })
    const data = r.ok ? await r.json() : null
    if (!Array.isArray(data) || data.length !== ask.length) return out
    if (cache.size > MAX) cache.clear()
    ask.forEach((isbn, i) => {
      const yen = yenOf(data[i])
      cache.set(isbn, { yen, at: now })
      out.set(isbn, yen)
    })
  } catch { /* openBD unreachable: no suggestions this time */ }
  return out
}
