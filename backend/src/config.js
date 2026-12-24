const mode = process.env.NODE_ENV || (process.env.npm_lifecycle_event === 'start' ? 'production' : 'development')
if (!['production', 'development', 'test'].includes(mode)) throw new Error('Invalid NODE_ENV')
export const PRODUCTION = mode === 'production'
export const GOOGLE_CLIENT_ID = process.env.GOOGLE_CLIENT_ID?.trim() || ''
export const HOST = process.env.HOST || '127.0.0.1'
function integer(name, fallback, min, max) {
  const n = Number(process.env[name] ?? fallback)
  if (!Number.isSafeInteger(n) || n < min || n > max) throw new Error('Invalid setting ' + name)
  return n
}
export const PORT = integer('PORT', 3000, 1, 65535)
// Serverless hosts (Vercel) keep sessions, login challenges and login rate limits in PostgreSQL.
// Default: postgres on Vercel, a local SQLite file elsewhere.
const store = process.env.SESSION_STORE || (process.env.VERCEL ? 'postgres' : 'sqlite')
if (!['postgres', 'sqlite'].includes(store)) throw new Error('Invalid setting SESSION_STORE')
export const SHARED_STATE = store === 'postgres'
// AI calls per minute for the whole shop (card price search, card details, photo and barcode reading)
export const AI_SHOP_LIMIT = integer('AI_SHOP_LIMIT', 40, 1, 10000)
export const DB_POOL_MAX = integer('DB_POOL_MAX', process.env.VERCEL ? 3 : 10, 1, 100)
export const SESSION_MAX_MS = integer('SESSION_MAX_HOURS', 720, 1, 8760) * 3600000
export const SESSION_IDLE_MS = integer('SESSION_IDLE_HOURS', 168, 1, 8760) * 3600000
export const LOW_STOCK_MAX = integer('LOW_STOCK_MAX', 5, 0, 2147483647)
export const BOOK_LOW_STOCK_MAX = integer('BOOK_LOW_STOCK_MAX', 2, 0, 2147483647)
// "off" skips the Open Library lookup on the receive page
export const BOOK_API_ENABLED = process.env.BOOK_API !== 'off'
// AI fills in title / author / publisher of a book that is new to the shop (receive page).
// Set GEMINI_API_KEY or ANTHROPIC_API_KEY in .env; with neither, the form is filled in by hand.
export const GEMINI_API_KEY = process.env.GEMINI_API_KEY ?? ''
export const ANTHROPIC_API_KEY = process.env.ANTHROPIC_API_KEY ?? ''
// AI_PROVIDER=gemini|anthropic forces one when both keys exist
export const AI_PROVIDER = process.env.AI_PROVIDER || (GEMINI_API_KEY ? 'gemini' : ANTHROPIC_API_KEY ? 'anthropic' : '')
export const AI_ENABLED = (AI_PROVIDER === 'gemini' && !!GEMINI_API_KEY) || (AI_PROVIDER === 'anthropic' && !!ANTHROPIC_API_KEY)
export const AI_MODEL = process.env.AI_MODEL || (AI_PROVIDER === 'gemini' ? 'gemini-3.5-flash-lite' : 'claude-haiku-5-5')
