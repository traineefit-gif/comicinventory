import express from 'express'
import { existsSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { pool } from './db.js'
import { PORT } from './config.js'
import { errorHandler } from './lib/http.js'
import { router as dashboard } from './routes/dashboard.js'
import { router as books } from './routes/books.js'
import { router as cards } from './routes/cards.js'
import { router as sets } from './routes/sets.js'
import { router as locations } from './routes/locations.js'
import { router as movements } from './routes/movements.js'

export const app = express()
app.disable('x-powered-by')
app.use(express.json({ limit: '1mb' }))

app.get('/api/health', async (_req, res) => {
  await pool.query('SELECT 1')
  res.json({ ok: true })
})
app.use('/api/dashboard', dashboard)
app.use('/api/books', books)
app.use('/api/cards', cards)
app.use('/api/book-sets', sets)
app.use('/api/locations', locations)
app.use('/api/stock-movements', movements)
app.use('/api', (_req, res) => res.status(404).json({ error: 'not found' }))

// production: serve the built frontend (npm run build in ../frontend)
const dist = fileURLToPath(new URL('../../frontend/dist', import.meta.url))
if (existsSync(dist)) app.use(express.static(dist))

app.use(errorHandler)

app.listen(PORT, () => console.log(`API listening on http://localhost:${PORT}`))
