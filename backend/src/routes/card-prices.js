import { Router } from 'express'
import { aiLimit } from '../middleware/access.js'
import { draftCard, getExchangeRates, identifyCardPhoto, identifySealedProduct, searchCardPrices } from '../lib/card-prices.js'

export const router = Router()

router.get('/exchange-rates', async (_req, res) => {
  res.json(await getExchangeRates())
})

router.post('/search', aiLimit(8, 'ai-card-search'), async (req, res) => {
  res.json(await searchCardPrices(req.body))
})

router.post('/draft', aiLimit(6, 'ai-card-draft'), async (req, res) => {
  res.json(await draftCard(req.body))
})

router.post('/identify-photo', aiLimit(6, 'ai-card-photo'), async (req, res) => {
  res.json(await identifyCardPhoto(req.body))
})

// a booster box / pack by its barcode (receive page, when the EAN-13 is not in stock yet)
router.post('/identify-ean', aiLimit(6, 'ai-card-ean'), async (req, res) => {
  res.json(await identifySealedProduct(req.body))
})
