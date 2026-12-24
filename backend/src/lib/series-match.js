// Matching a book to the shop's series without being fooled by case, spaces or punctuation
// ("Chainsaw Man" = "Chainsawman", "マッシュル-MASHLE-" = "マッシュル -MASHLE-").

// lower case, full-width folded, "×" read as "x" (SPY×FAMILY = Spy x Family), no spaces / punctuation / symbols
export const seriesKey = (s) => String(s ?? '').normalize('NFKC').toLowerCase().replace(/[×✕]/g, 'x').replace(/[\s\p{P}\p{S}]/gu, '')

// "สปาย x แฟมิลี่ เล่ม 3", "Frieren volume 2" -> the series part only
export const withoutVolume = (s) => String(s ?? '').replace(/(?:เล่ม(?:ที่)?|vol(?:ume)?\.?|#|no\.?|第)\s*\d+\s*(?:巻)?\s*$/i, '').replace(/\s+\d{1,3}\s*$/, '').trim()

const FIELDS = ['title_en', 'title_jp', 'title_th']

// The few series that may be the one a book belongs to, best first: the AI is shown only these instead of the whole list.
export function seriesCandidates(all, names, limit = 15) {
  const keys = [...new Set(names.map((n) => seriesKey(withoutVolume(n))).filter((k) => k.length >= 2))]
  if (!keys.length) return []
  const scored = []
  for (const s of all) {
    let best = 0
    for (const f of FIELDS) {
      const sk = seriesKey(s[f])
      if (sk.length < 2) continue
      for (const k of keys) {
        const short = Math.min(sk.length, k.length)
        const score = sk === k ? 100
          : (sk.startsWith(k) || k.startsWith(sk)) && short >= 3 ? 60 + short / Math.max(sk.length, k.length) * 20
          // a name inside another only counts when it is most of it ("コミックス" must not pull in "ミックス")
          : (sk.includes(k) || k.includes(sk)) && short >= 4 && short * 2 >= Math.max(sk.length, k.length) ? 40 + short / Math.max(sk.length, k.length) * 20 : 0
        if (score > best) best = score
      }
    }
    if (best) scored.push([best, s])
  }
  return scored.sort((a, b) => b[0] - a[0]).slice(0, limit).map(([, s]) => s)
}

// Can this series be the book's when the Japanese database names the book `japaneseTitle`?
// The same title, or one that only adds a Latin reading ("マッシュル" / "マッシュル-MASHLE-");
// a different Japanese title is another series, e.g. a spin-off ("僕のヒーローアカデミア" vs "僕のヒーローアカデミア すまっしゅ!!").
export function agreesWithJapanese(series, japaneseTitle) {
  const truth = seriesKey(japaneseTitle), own = seriesKey(series?.title_jp)
  if (!truth || !own || truth === own) return true
  const [short, long] = truth.length < own.length ? [truth, own] : [own, truth]
  return long.startsWith(short) && /^[a-z0-9]+$/.test(long.slice(short.length))
}

// The series with exactly the same name (ignoring case, spaces and punctuation): English first, then Japanese.
export function sameSeries(all, { title_en, title_jp }) {
  const en = seriesKey(title_en), jp = seriesKey(title_jp)
  return (en && all.find((s) => seriesKey(s.title_en) === en)) || (jp && all.find((s) => seriesKey(s.title_jp) === jp)) || null
}
