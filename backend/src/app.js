import express from 'express'
import helmet from 'helmet'
import { existsSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { pool } from './db.js'
import { GOOGLE_CLIENT_ID, PRODUCTION } from './config.js'
import { installAccess, limiter } from './middleware/access.js'
import { errorHandler } from './lib/http.js'
import { router as dashboard } from './routes/dashboard.js'
import { router as books } from './routes/books.js'
import { router as cards } from './routes/cards.js'
import { router as cardSets } from './routes/card-sets.js'
import { router as cardPrices } from './routes/card-prices.js'
import { router as locations } from './routes/locations.js'
import { router as movements } from './routes/movements.js'
import { ingest as shopeeIngest, router as shopee } from './routes/shopee.js'
import { router as sales } from './routes/sales.js'
import { router as deletions } from './routes/deletions.js'

export const app = express()
const google = 'https://accounts.google.com/gsi/'
if (process.env.TRUST_LOOPBACK_PROXY === 'true') app.set('trust proxy', 'loopback')
// Vercel's edge sets X-Forwarded-For to the client address, one hop in front of the function.
else if (process.env.VERCEL) app.set('trust proxy', 1)
app.use(helmet({
  contentSecurityPolicy: { directives: {
    'frame-ancestors': ["'none'"],
    'img-src': ["'self'", 'data:', 'https:', 'http:'],
    'font-src': ["'self'", 'https://fonts.gstatic.com'],
    'style-src': ["'self'", "'unsafe-inline'", 'https://fonts.googleapis.com', ...(GOOGLE_CLIENT_ID ? [google + 'style'] : [])],
    ...(GOOGLE_CLIENT_ID && {
      'script-src': ["'self'", google + 'client'],
      'connect-src': ["'self'", google],
      'frame-src': [google],
    }),
    'upgrade-insecure-requests': PRODUCTION ? [] : null,
  } },
  ...(GOOGLE_CLIENT_ID && { crossOriginOpenerPolicy: { policy: 'same-origin-allow-popups' } }),
  strictTransportSecurity: PRODUCTION,
  referrerPolicy: { policy: GOOGLE_CLIENT_ID ? 'strict-origin-when-cross-origin' : 'no-referrer' },
}))
app.use((req, res, next) => {
  res.set('Permissions-Policy', 'camera=(self), microphone=(), geolocation=()')
  next()
})
app.use('/api', (req, res, next) => {
  res.set('Cache-Control', 'no-store')
  next()
}, limiter(600))

app.get('/api/health', async (_req, res) => {
  try {
    // Check the current schema and read permissions without loading inventory or photos.
    await pool.query(`SELECT b.id, b.cost_thb, m.issue_channel, m.history_only, c.name_th, c.name_en, c.name_jp, c.set_name,
      c.card_number, c.rarity, c.language, c.created_at, c.photo_jpeg, c.product_type, c.ean13, c.set_code, c.hp, c.illustrator, c.product_code, a.receipt_item_id, l.code
      FROM "MD_books" b, "TD_stock_movements" m, "MD_cards" c,
        "TD_card_price_assessments" a, "SD_locations_status" l LIMIT 0`)
    res.json({ ok: true })
  } catch (err) {
    console.error('Readiness check failed', err.code ?? err.name)
    res.status(503).json({ ok: false })
  }
})
// Gmail Apps Script posts here with its own key, before the browser login / origin checks
app.use('/api/shopee/ingest', shopeeIngest)
app.use('/api', express.json({ limit: '1mb' }))
export const closeAccess = await installAccess(app)
app.use('/api/dashboard', dashboard)
app.use('/api/books', books)
app.use('/api/card-sets', cardSets)
app.use('/api/cards', cards)
app.use('/api/card-prices', cardPrices)
app.use('/api/locations', locations)
app.use('/api/stock-movements', movements)
app.use('/api/shopee', shopee)
app.use('/api/sales', sales)
app.use('/api/deletions', deletions)
app.use('/api', (_req, res) => res.status(404).json({ error: 'not found' }))

const dist = fileURLToPath(new URL('../../frontend/dist', import.meta.url))
if (existsSync(dist)) app.use(express.static(dist))
app.use(errorHandler)
