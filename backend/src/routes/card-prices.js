import { Router } from 'express'
import { limiter } from '../middleware/access.js'
import { draftCard, getExchangeRates, identifyCardPhoto, searchCardPrices } from '../lib/card-prices.js'

export const router = Router()

router.get('/exchange-rates', async (_req, res) => {
  res.json(await getExchangeRates())
})

router.post('/search', limiter(8), async (req, res) => {
  res.json(await searchCardPrices(req.body))
})

router.post('/draft', limiter(6), async (req, res) => {
  res.json(await draftCard(req.body))
})

router.post('/identify-photo', limiter(6), async (req, res) => {
  res.json(await identifyCardPhoto(req.body))
})
