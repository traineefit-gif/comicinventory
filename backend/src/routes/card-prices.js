import { Router } from 'express'
import { limiter } from '../middleware/access.js'
import { draftCard, getExchangeRates, identifyCardPhoto, identifySealedProduct, searchCardPrices } from '../lib/card-prices.js'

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

// a booster box / pack by its barcode (receive page, when the EAN-13 is not in stock yet)
router.post('/identify-ean', limiter(6), async (req, res) => {
  res.json(await identifySealedProduct(req.body))
})
