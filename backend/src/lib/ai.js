import { AI_ENABLED, AI_MODEL, AI_PROVIDER, ANTHROPIC_API_KEY, GEMINI_API_KEY } from '../config.js'

const SYSTEM = `You help a comic / manga shop register a book it scans by ISBN.
You get the ISBN and "evidence" from book databases (openbd = Japanese publishing database, very reliable for Japanese books; open_library; either may be empty). Evidence beats your memory, and the list of series the shop already has.
1. Decide whether the book is a volume of one of the existing series. If so, set "series_label" to that series' label EXACTLY as listed; otherwise null.
2. Always fill the authors too (Japanese name in kanji where known, English romanisation, Thai transliteration), not just the titles. The publisher must be its English name (e.g. Shueisha, Kodansha, Shogakukan, Kadokawa), never Japanese script. Fill the titles (Japanese / English / Thai), the authors (Japanese / English / Thai), the publisher and the volume number.
 - "title" is the SERIES title without the volume number.
 - Use the official titles. For Thai, give the official Thai edition title only if you are sure; otherwise a plain transliteration.
 - Use an empty string for anything you do not know. NEVER invent a book: if you cannot identify it from the data given and your own knowledge, return empty strings and confidence "low".
3. "confidence": "high" only when the data clearly identifies the book, "low" otherwise.
If "user_hint" is present, the user has told you which book this is: the book IS that title. Do not substitute a different series, even if it looks similar. Use the ISBN only to work out the volume number, and fill in that series' real details.
Each language field must use only that language's own script (Thai only in *_th, Japanese in *_jp, Latin letters in *_en).
Always answer with the structured result only.`

const STR = { type: 'string' }
const TOOL = {
  name: 'report_book',
  description: 'Report the identified book',
  input_schema: {
    type: 'object',
    properties: {
      series_label: { type: ['string', 'null'] },
      title_jp: STR, title_en: STR, title_th: STR,
      author_jp: STR, author_en: STR, author_th: STR,
      publisher: STR, volume_label: STR,
      confidence: { type: 'string', enum: ['high', 'low'] },
    },
    required: ['series_label', 'title_jp', 'title_en', 'title_th', 'author_jp', 'author_en', 'author_th', 'publisher', 'volume_label', 'confidence'],
  },
}

const FIELDS = TOOL.input_schema.properties
// the same shape in Gemini's schema dialect (upper-case types, nullable instead of a type list)
const GEMINI_SCHEMA = {
  type: 'OBJECT',
  properties: Object.fromEntries(Object.entries(FIELDS).map(([k, v]) => [k,
    k === 'series_label' ? { type: 'STRING', nullable: true } : v.enum ? { type: 'STRING', enum: v.enum } : { type: 'STRING' }])),
  required: TOOL.input_schema.required,
}

async function callClaude(prompt) {
  const r = await fetch('https://api.anthropic.com/v1/messages', {
    method: 'POST', redirect: 'error',
    headers: { 'content-type': 'application/json', 'x-api-key': ANTHROPIC_API_KEY, 'anthropic-version': '2023-06-01' },
    body: JSON.stringify({ model: AI_MODEL, max_tokens: 1024, system: SYSTEM, tools: [TOOL], tool_choice: { type: 'tool', name: 'report_book' }, messages: [{ role: 'user', content: prompt }] }),
    signal: AbortSignal.timeout(20000),
  })
  if (!r.ok) throw new Error(String(r.status))
  return (await r.json()).content?.find((b) => b.type === 'tool_use')?.input ?? null
}

const post = (model, body) => fetch(`https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`, {
  method: 'POST', redirect: 'error',
  headers: { 'content-type': 'application/json', 'x-goog-api-key': GEMINI_API_KEY },
  body: JSON.stringify(body),
  signal: AbortSignal.timeout(40000),
})
const textOf = async (r) => {
  if (!r.ok) throw new Error(String(r.status))
  return (await r.json()).candidates?.[0]?.content?.parts?.map((p) => p.text ?? '').join('') ?? ''
}

async function callGemini(prompt, deep) {
  const contents = [{ role: 'user', parts: [{ text: prompt }] }]
  const systemInstruction = { parts: [{ text: SYSTEM }] }
  if (deep) {
    // "search again": let Gemini check the ISBN / title on Google first. JSON mode cannot be combined with search, so parse the text.
    try {
      const text = await textOf(await post(AI_MODEL, {
        systemInstruction, tools: [{ google_search: {} }], generationConfig: { temperature: 0.1 },
        contents: [{ role: 'user', parts: [{ text: prompt + '\n\nSearch the web to verify the book first. Reply with ONLY one JSON object with the keys: ' + TOOL.input_schema.required.join(', ') + '.' }] }],
      }))
      const m = text.match(/\{[\s\S]*\}/)
      if (m) return { ...JSON.parse(m[0]), _searched: true } // answer checked on the web
    } catch { console.error('AI web search failed, using plain lookup') }
  }
  const text = await textOf(await post(AI_MODEL, {
    systemInstruction, contents, generationConfig: { responseMimeType: 'application/json', responseSchema: GEMINI_SCHEMA, temperature: 0.2 },
  }))
  return text ? { ...JSON.parse(text), _searched: false } : null
}

// drop characters that cannot belong to a Thai / Japanese / English field (models sometimes slip in Korean or Cyrillic letters)
const KEEP = /[\p{Script=Hangul}\p{Script=Cyrillic}\p{Script=Arabic}\p{Script=Hebrew}\p{Script=Devanagari}]/gu
function clean(o) {
  if (!o || typeof o !== 'object') return null
  const result = { _searched: AI_PROVIDER === 'gemini' && o._searched === true }
  for (const k of Object.keys(FIELDS)) {
    if (typeof o[k] === 'string') result[k] = o[k].replace(KEEP, '').trim().slice(0, 300)
  }
  return result
}

// Asks the AI to identify a new ISBN. `hint` is what the user typed to correct a wrong guess; `deep` turns on a web search (Gemini).
// Returns the book fields, or null when AI is off / fails (the caller falls back to manual entry).
export async function identifyBook({ isbn, evidence, series, hint = '', deep = false }) {
  if (!AI_ENABLED) return null
  const known = series.slice(0, 300).map((s) => ({ label: s.label, title_jp: s.title_jp, title_en: s.title_en, title_th: s.title_th, author_en: s.author_en }))
  const prompt = JSON.stringify({
    isbn, evidence: evidence ?? null, existing_series: known,
    ...(hint && { user_hint: `The user says this book is: "${hint}". Trust this over the Open Library data, and find that book's real details.` }),
  })
  try {
    return clean(await (AI_PROVIDER === 'gemini' ? callGemini(prompt, deep) : callClaude(prompt)))
  } catch {
    console.error('AI lookup failed')
    return null
  }
}
