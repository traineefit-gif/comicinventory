import { BOOK_API_ENABLED } from '../config.js'
import { query } from '../db.js'
import { identifyBook } from './ai.js'
import { HttpError } from './http.js'
import { BOOKS_BASE } from './inventory-queries.js'
import { isbnChecksumOk } from './isbn.js'
import { coverUrl } from './validation.js'
import { agreesWithJapanese, sameSeries, seriesCandidates } from './series-match.js'

// Discard an invalid external cover independently of the rest of the metadata.
function externalCover(value) {
  try { return coverUrl(value) } catch { return null }
}

// Open Library lookup by ISBN. Only the ISBN leaves the server. Returns null when disabled, not found or unreachable.
async function bookApi(isbn) {
  if (!BOOK_API_ENABLED) return null
  try {
    const r = await fetch(`https://openlibrary.org/api/books?bibkeys=ISBN:${isbn}&format=json&jscmd=data`, { signal: AbortSignal.timeout(4000) })
    if (!r.ok) return null
    const d = (await r.json())[`ISBN:${isbn}`]
    if (typeof d?.title !== 'string' || !d.title) return null
    return {
      title: d.title,
      author: d.authors?.[0]?.name ?? '',
      publisher: d.publishers?.[0]?.name ?? '',
      cover_url: externalCover(d.cover?.large) ?? externalCover(d.cover?.medium),
    }
  } catch {
    return null
  }
}

// openBD (Japan's book database, no key needed) knows most books printed in Japan: title, author, publisher, sometimes a cover.
// Only the ISBN leaves the server. Returns null when not found or unreachable.
async function openBd(isbn) {
  if (!BOOK_API_ENABLED || !/^97[89]4/.test(isbn)) return null
  try {
    const r = await fetch(`https://api.openbd.jp/v1/get?isbn=${isbn}`, { signal: AbortSignal.timeout(4000) })
    const m = r.ok && (await r.json())?.[0]?.summary
    if (typeof m?.title !== 'string' || !m.title) return null
    const [jp, en] = m.title.split(/\s+=\s+/) // "カリガリ! = KARI GARI! 3"
    const vol = (en ?? jp).match(/\s(\d{1,3})$/)?.[1] ?? ''
    const strip = (x) => (x ?? '').replace(/\s+\d{1,3}$/, '').trim()
    return {
      title_jp: strip(jp), title_en: strip(en), volume_label: m.volume || vol, series_jp: m.series || '',
      author: String(m.author ?? '').replace(/[／/].*$/, '').replace(/\s*,\s*/g, ' ').trim(), publisher: m.publisher ?? '', cover_url: externalCover(m.cover),
    }
  } catch {
    return null
  }
}

// a cover that really exists (Open Library answers 404 when it has none)
async function olCover(isbn) {
  if (!BOOK_API_ENABLED) return null
  const url = `https://covers.openlibrary.org/b/isbn/${isbn}-L.jpg?default=false`
  try { return (await fetch(url, { method: 'HEAD', signal: AbortSignal.timeout(4000) })).ok ? url : null } catch { return null }
}

// "Chainsaw Man, Vol. 2" -> { name: "Chainsaw Man", volume: "2" }
function splitVolume(raw) {
  const m = raw.match(/^(.*?)[\s,:-]*(?:vol(?:ume)?\.?|#|no\.?|เล่ม(?:ที่)?)\s*(\d+)\s*$/i)
  return m ? { name: m[1].trim(), volume: m[2] } : { name: raw.trim(), volume: '' }
}

export async function lookupBook(isbn, hint, again) {
  // no ISBN (book added by hand): identify it from what the user typed, with AI + web search
  if (!isbn) {
    if (!hint) throw new HttpError(400, 'isbn or q required')
    const all = await seriesRows()
    const ai = tidyAi(await identifyBook({ isbn: '', evidence: null, series: seriesCandidates(all, [hint]), hint, deep: true }), all)
    const volume_label = String(ai?.volume_label ?? '')
    const s = ai?.series_label && all.find((x) => x.label === ai.series_label)
    if (s) return { found: false, draft: { cover_url: null, volume_label, source: 'set', ...s, label: undefined } }
    if (ai && (ai.title_en || ai.title_jp || ai.title_th)) {
      return { found: false, draft: { cover_url: null, ...ai, series_label: undefined, volume_label, source: 'ai' } }
    }
    return { found: false, draft: { source: 'manual', cover_url: null, volume_label: '' } }
  }
  const { rows } = await query(`SELECT * FROM (${BOOKS_BASE}) x WHERE isbn = $1`, [isbn])
  if (rows[0]) return { found: true, book: rows[0] }
  // not in stock and the check digit is wrong: a typo or a misread barcode, not a book to look up
  if (!isbnChecksumOk(isbn)) throw new HttpError(422, 'isbn check digit')

  const [ext, jp] = await Promise.all([bookApi(isbn), openBd(isbn)])
  const evidence = { open_library: ext, openbd: jp }
  const empty = { source: 'manual', cover_url: null, volume_label: '' }
  const split = ext ? splitVolume(ext.title) : { name: '', volume: '' }
  const base = ext ? { title_raw: ext.title, volume_label: split.volume, cover_url: ext.cover_url } : { ...empty, ...(jp && { title_raw: jp.title_jp, volume_label: jp.volume_label }) }
  // same series already registered? reuse its spelling of title / author / publisher
  if (ext && !again) {
    const s = (await seriesRows(split.name))[0]
    if (s) return { found: false, draft: { ...base, source: 'set', ...s, label: undefined } }
  }
  // otherwise ask the configured AI provider: it may recognise a registered series under a different spelling, or fill in a brand-new one
  // fill what the AI left blank from the databases (never overwrites a name taken from the shop's own series)
  const enrich = async (d, keepNames = false) => {
    const out = { ...d }
    const fill = (k, v) => { if (v && !out[k]) out[k] = v }
    if (!keepNames) { fill('author_jp', jp?.author); fill('title_jp', jp?.title_jp); fill('publisher', /^[\x20-\x7e]+$/.test(jp?.publisher ?? '') ? jp.publisher : '') }
    fill('author_jp', /[ぁ-んァ-ヶ一-龠]/.test(ext?.author ?? '') ? ext.author : '')
    if (!keepNames) { fill('author_en', ext?.author && !/[ぁ-んァ-ヶ一-龠]/.test(ext.author) ? ext.author : ''); fill('publisher', ext?.publisher) }
    fill('volume_label', jp?.volume_label)
    fill('cover_url', jp?.cover_url)
    if (!out.cover_url) out.cover_url = await olCover(isbn)
    return out
  }
  const all = await seriesRows()
  // only the series whose names resemble what the databases call this book (not the whole catalogue);
  // openBD's "series" is the imprint (e.g. ジャンプコミックス), not the manga, so it is left out
  const shown = seriesCandidates(all, [ext?.title, jp?.title_jp, jp?.title_en, hint])
  const ai = tidyAi(await identifyBook({ isbn, evidence, series: shown, hint, deep: again }), all, jp?.title_jp)
  if (ai) {
    const volume = String(ai.volume_label || split.volume || '')
    const s = ai.series_label && all.find((x) => x.label === ai.series_label)
    if (s) return { found: false, draft: await enrich({ ...base, volume_label: volume, source: 'set', ...s, label: undefined }, true) }
    if (ai.title_en || ai.title_jp || ai.title_th) {
      return { found: false, draft: await enrich({ ...base, ...ai, series_label: undefined, volume_label: volume, source: 'ai' }) }
    }
  }
  if (!ext) return { found: false, draft: await enrich({ ...base, ...(jp && { title_jp: jp.title_jp, title_en: jp.title_en }) }) }
  return { found: false, draft: await enrich({ ...base, source: 'manual', title_en: split.name, author_en: ext.author, publisher: ext.publisher }) }
}

// Tidy an AI answer: a Thai title is kept only when it came from a web search (never a guess),
// a series the shop already has is recognised by its English / Japanese title even if the AI missed it
// (ignoring case, spaces and punctuation), and a series whose Japanese title contradicts the Japanese database
// (openBD) is refused: that is another series such as a spin-off, and its authors must not be copied onto this book.
function tidyAi(ai, all, japaneseTitle = '') {
  if (!ai) return ai
  const { _searched, ...out } = ai
  if (!_searched) out.title_th = ''
  const picked = out.series_label && all.find((s) => s.label === out.series_label)
  if (!picked || !agreesWithJapanese(picked, japaneseTitle)) {
    const same = sameSeries(all, { title_en: out.title_en, title_jp: japaneseTitle || out.title_jp })
    out.series_label = same && agreesWithJapanese(same, japaneseTitle) ? same.label : null
  }
  return out
}

// One entry per series, using the names of its first registered book; longest series title first
export async function seriesRows(prefix = null) {
  const { rows } = await query(
    `SELECT DISTINCT ON (bs.id) coalesce(bs.title_en, bs.title_th, bs.title_jp) AS label,
            bs.title_jp, bs.title_en, bs.title_th, b.author_jp, b.author_en, b.author_th, b.publisher, length(bs.title_en) AS len
       FROM "MD_book_sets" bs JOIN "MD_books" b ON b.book_set_id = bs.id
      WHERE $1::text IS NULL OR starts_with(lower($1), lower(bs.title_en))
      ORDER BY bs.id, b.id`,
    [prefix],
  )
  return rows
    .sort((a, b) => (b.len ?? 0) - (a.len ?? 0))
    .map(r => Object.fromEntries(Object.entries(r).filter(([key]) => key !== 'len').map(([k, v]) => [k, v ?? ''])))
}
