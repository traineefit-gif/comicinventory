// Find the official Thai edition title of each series that has none, by searching the web (Gemini + Google Search).
// Only titles backed by a search result are kept; anything not found stays empty. Nothing is invented.
//
//   node --env-file=.env scripts/find_thai_titles.mjs search [--limit N] [--out file.json]
//       searches series with no Thai title and writes / resumes results in the JSON file (default thai_titles.json)
//   node --env-file=.env scripts/find_thai_titles.mjs apply [--out file.json]
//       writes the found titles to MD_book_sets.title_th and to MD_books.title_th of its books (only where empty)
import { readFileSync, writeFileSync, existsSync } from 'node:fs'
import pg from 'pg'
import { databaseConfig } from '../src/database-config.js'

const arg = (k, d) => { const i = process.argv.indexOf(k); return i > 0 ? process.argv[i + 1] : d }
const cmd = process.argv[2]
const OUT = arg('--out', 'thai_titles.json')
const LIMIT = Number(arg('--limit', 1e9))
const MODEL = process.env.AI_MODEL || 'gemini-3.5-flash-lite'
const KEY = process.env.GEMINI_API_KEY
const THAI = /[฀-๿]/

const db = new pg.Client(databaseConfig())

const PROMPT = (s) => `Find the OFFICIAL Thai-language edition title of this Japanese manga / light novel, as actually published or sold in Thailand.

Series: ${JSON.stringify({ title_en: s.title_en, title_jp: s.title_jp, author_en: s.author_en, author_jp: s.author_jp, japanese_publisher: s.publisher })}

Rules:
- Search the web first (Thai publishers such as Siam Inter Comics, Vibulkij, NED, Luckpim, Phoenix Next, Dexpress, First Page Pro, Zenshu, Bongkoch, Animag; Thai stores such as naiin.com, se-ed.com, b2s, kinokuniya Thailand, meb, ookbee; Thai wikis / databases).
- Only give a Thai title that you actually saw written on a page you found for THIS series (same author). Copy it exactly as written, without the volume number.
- Never translate, transliterate or guess a title yourself. If there is no Thai edition, or you are not sure it is the same series, leave title_th empty.
Reply with ONLY one JSON object: {"title_th": "", "thai_publisher": "", "source_url": "", "seen_text": ""}
(seen_text = the exact snippet from the page that contains the Thai title)`

async function ask(s, tries = 4) {
  for (let n = 1; ; n++) {
    const r = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(MODEL)}:generateContent`, {
      method: 'POST', redirect: 'error',
      headers: { 'content-type': 'application/json', 'x-goog-api-key': KEY },
      body: JSON.stringify({ tools: [{ google_search: {} }], generationConfig: { temperature: 0 }, contents: [{ role: 'user', parts: [{ text: PROMPT(s) }] }] }),
      signal: AbortSignal.timeout(60000),
    }).catch((e) => ({ ok: false, status: 0, text: async () => e.message }))
    if (r.ok) {
      const j = await r.json()
      const c = j.candidates?.[0]
      const text = c?.content?.parts?.map((p) => p.text ?? '').join('') ?? ''
      const sources = (c?.groundingMetadata?.groundingChunks ?? []).map((g) => g.web?.title || g.web?.uri).filter(Boolean)
      const queries = c?.groundingMetadata?.webSearchQueries ?? []
      let out = {}
      try { out = JSON.parse(text.match(/\{[\s\S]*\}/)?.[0] ?? '{}') } catch {}
      return { ...out, sources, queries }
    }
    if (n >= tries || ![0, 429, 500, 502, 503, 504].includes(r.status)) return { error: String(r.status) }
    await new Promise((ok) => setTimeout(ok, 2000 * 2 ** n))
  }
}

// keep a title only if it is Thai, came out of a real web search, and is not just the English / Japanese name
function verdict(s, a) {
  const th = String(a.title_th ?? '').replace(/\s*(เล่ม|vol\.?)\s*\d+\s*$/i, '').trim()
  if (a.error) return { status: 'error', reason: a.error }
  if (!th) return { status: 'not_found' }
  if (!THAI.test(th)) return { status: 'rejected', reason: 'no Thai script', title_th: th }
  if (!a.sources?.length) return { status: 'rejected', reason: 'no web source', title_th: th }
  return { status: 'found', title_th: th }
}

async function search() {
  const done = existsSync(OUT) ? JSON.parse(readFileSync(OUT, 'utf8')) : {}
  const { rows } = await db.query(
    `SELECT DISTINCT ON (bs.id) bs.id, bs.title_en, bs.title_jp, b.author_en, b.author_jp, b.publisher
       FROM "MD_book_sets" bs JOIN "MD_books" b ON b.book_set_id = bs.id
      WHERE coalesce(btrim(bs.title_th), '') = '' ORDER BY bs.id, b.id`)
  const todo = rows.filter((s) => !done[s.id] || done[s.id].status === 'error').slice(0, LIMIT)
  console.log(`${rows.length} series without a Thai title, ${todo.length} to search now`)
  let i = 0
  const worker = async () => {
    while (i < todo.length) {
      const s = todo[i++]
      const a = await ask(s)
      done[s.id] = { title_en: s.title_en, title_jp: s.title_jp, ...verdict(s, a), thai_publisher: a.thai_publisher, source_url: a.source_url, seen_text: a.seen_text, sources: a.sources, queries: a.queries }
      const d = done[s.id]
      console.log(i, todo.length, d.status)
      writeFileSync(OUT, JSON.stringify(done, null, 1))
    }
  }
  await Promise.all([worker(), worker(), worker()])
  const count = (k) => Object.values(done).filter((d) => d.status === k).length
  console.log({ found: count('found'), not_found: count('not_found'), rejected: count('rejected'), error: count('error') })
}

async function apply() {
  const done = JSON.parse(readFileSync(OUT, 'utf8'))
  const found = Object.entries(done).filter(([, d]) => d.status === 'found')
  await db.query('BEGIN')
  let sets = 0, books = 0
  for (const [id, d] of found) {
    sets += (await db.query(`UPDATE "MD_book_sets" SET title_th = $1 WHERE id = $2 AND coalesce(btrim(title_th), '') = ''`, [d.title_th, id])).rowCount
    books += (await db.query(`UPDATE "MD_books" SET title_th = $1 WHERE book_set_id = $2 AND coalesce(btrim(title_th), '') = ''`, [d.title_th, id])).rowCount
  }
  await db.query('COMMIT')
  console.log(`updated ${sets} series and ${books} books`)
}

if (!['search', 'apply'].includes(cmd)) { console.error('usage: find_thai_titles.mjs search [--limit N] | apply'); process.exit(1) }
if (cmd === 'search' && !KEY) { console.error('GEMINI_API_KEY is not set'); process.exit(1) }
try {
  await db.connect()
  await (cmd === 'search' ? search() : apply())
} catch (err) {
  console.error('Title operation failed', err.code ?? err.name)
  process.exitCode = 1
} finally { await db.end() }
