// Settings read from the environment (see ../.env.example)
export const PORT = Number(process.env.PORT ?? 3000)
// stock <= this number is "low stock"
export const LOW_STOCK_MAX = Number(process.env.LOW_STOCK_MAX ?? 5)
// shown as the operator on movements until real sign-in exists
export const OPERATOR = process.env.DEFAULT_OPERATOR ?? 'Alex K.'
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
