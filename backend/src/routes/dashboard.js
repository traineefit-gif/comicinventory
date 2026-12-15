import { Router } from 'express'
import { summaryOf } from '../lib/stock.js'
import { BOOKS_BASE, CARDS_BASE } from '../lib/inventory-queries.js'

export const router = Router()

router.get('/summary', async (_req, res) => {
  const [books, cards] = await Promise.all([summaryOf(BOOKS_BASE), summaryOf(CARDS_BASE)])
  res.json({ books, cards })
})
