export const CARD_MARKETS = {
  tcgcardprice: { label: 'TCGCardPrice', domain: 'tcgcardprice.com' },
  cardstreet: { label: 'Cardstreet', domain: 'cardstreet.app' },
  cardzcenter: { label: 'Cardz Center', domain: 'cardzcenter.com' },
  yuyutei: { label: 'Yuyu-tei', domain: 'yuyu-tei.jp' },
  ebay: { label: 'eBay', domain: 'ebay.com' },
  cardhobby: { label: 'CardHobby', domain: 'cardhobby.com.cn' },
}
export const GAMES = {
  Pokémon: 'poc', 'One Piece': 'opc', 'Yu-Gi-Oh!': 'ygo', 'Cardfight!! Vanguard': 'vg',
  'Weiss Schwarz': 'ws', 'Union Arena': 'ua', 'Dragon Ball': 'dbfw', Other: '',
}
export function recognizedGame(value) {
  if (Object.hasOwn(GAMES, value)) return value
  const label = value.normalize('NFKC').toLowerCase()
  if (/^(?:one\s*piece(?:\s*(?:card game|tcg))?|ワンピース(?:カードゲーム)?|วันพีซ)$/.test(label)) return 'One Piece'
  if (/^pok[eé]mon(?:\s*(?:trading card game|tcg))?$/.test(label)) return 'Pokémon'
  return ''
}
export const CURRENCIES = ['THB', 'JPY', 'USD', 'EUR', 'CNY', 'GBP', 'AUD', 'CAD', 'HKD', 'KRW', 'SGD']
export const MAX_MARKET_OFFERS = 10
const fieldLimits = { name: 160, game: 64, number: 40, setCode: 40, rarity: 48, language: 48, condition: 48, ean: 13, productCode: 40 }
export function safeCard(card) {
  const product = Object.fromEntries(Object.entries(fieldLimits).map(([key, max]) =>
    [key, typeof card?.[key] === 'string' ? card[key].trim().slice(0, max) : '']))
  product.kind = ['pack', 'box'].includes(card?.kind) ? card.kind : 'single'
  product.unitsPer = null
  if (product.kind === 'single') {
    product.ean = product.productCode = ''
  } else {
    product.number = product.rarity = product.condition = ''
    const units = Number(card?.unitsPer)
    if (Number.isInteger(units) && units > 0 && units <= 10000) product.unitsPer = units
  }
  return product
}

function marketUrl(value) {
  if (typeof value !== 'string' || value.length > 2048) return null
  try {
    const url = new URL(value)
    if (url.protocol === 'https:' && !url.username && !url.password && url.hostname.includes('.')) return url
  } catch { /* Imported records can omit the link. */ }
  return null
}

const sourceFor = host => Object.keys(CARD_MARKETS).find(source => {
  const { domain } = CARD_MARKETS[source]
  return host === domain || host.endsWith('.' + domain)
}) ?? host.replace(/^www\./, '')

export function externalCardSearch(card) {
  const chinese = /^(zh(?:[-_](?:cn|hans))?|simplified chinese|chinese|จีน|简体中文)$/i.test(card.language)
  const type = { box: 'booster box', pack: 'booster pack', single: 'card' }[card.kind]
  const words = [card.ean, card.name, card.number, card.setCode, card.productCode, chinese ? 'Chinese' : card.language,
    card.game === 'Other' ? '' : card.game, type, 'price'].filter(Boolean)
  return {
    web: 'https://www.google.com/search?q=' + encodeURIComponent(words.join(' ')),
    pikaqian: card.kind === 'single' && card.game === 'Pokémon' && chinese
      ? 'https://pikaqian.com/search?q=' + encodeURIComponent(card.name) : '',
  }
}

export function safeOffer(row) {
  if (!row) return null
  const url = marketUrl(row.url)
  const known = Object.hasOwn(CARD_MARKETS, row.source)
  const redirect = url?.hostname === 'vertexaisearch.cloud.google.com' && url.pathname.startsWith('/grounding-api-redirect/')
  if (redirect && !known && (typeof row.source !== 'string' || !/^[a-z0-9-]+(?:\.[a-z0-9-]+)+$/.test(row.source))) return null
  const source = redirect ? row.source : url ? sourceFor(url.hostname) : row.source
  if ((known && source !== row.source) || (!url && !known)) return null
  const raw = typeof row.price === 'string' ? row.price.trim().replaceAll(',', '') : row.price
  const price = typeof raw === 'number' || (typeof raw === 'string' && /^\d+(\.\d+)?$/.test(raw)) ? Number(raw) : NaN
  if (!Number.isFinite(price) || price <= 0 || price > 1e8 || !CURRENCIES.includes(row.currency)) return null
  return {
    source, price, currency: row.currency,
    url: url?.href ?? '',
    notes: typeof row.notes === 'string' ? row.notes.slice(0, 240) : '',
    manual: row.manual === true,
    ...(source === 'cardhobby' && row.kind === 'auctionBid' && row.manual !== true ? { kind: 'auctionBid' } : {}),
  }
}

const safeDate = value => typeof value === 'string' && Number.isFinite(Date.parse(value)) ? new Date(value).toISOString() : ''
export const cardKey = card => JSON.stringify(Object.values(safeCard(card)).map(value => String(value ?? '').toLowerCase()))

export function importMarketBackup(payload) {
  if (!Array.isArray(payload?.history) && !Array.isArray(payload?.valuationList)) throw new Error('invalid backup')
  return [payload.history, payload.valuationList].flatMap((group, index) => {
    if (!Array.isArray(group)) return []
    return group.slice(0, 200).flatMap(item => {
      const card = safeCard(item?.query ?? item?.result?.query ?? item?.result?.card ?? item?.card)
      if (!card.name) return []
      const result = item.result ?? item
      const sources = result.sources ?? {}
      const offers = Object.keys(CARD_MARKETS).flatMap(source => {
        const row = sources[source]
        if (row?.status !== 'found' && row?.status !== 'manual') return []
        const offer = safeOffer({ ...row, source, url: row.source_url, manual: row.status === 'manual' })
        return offer ? [offer] : []
      })
      return [{ card, offers, savedAt: safeDate(item.savedAt ?? result.timestamp), imported: true, pinned: index === 1 }]
    })
  })
}

export function mergeMarketHistory(existing, incoming) {
  const entries = new Map()
  for (const row of [...incoming, ...existing]) {
    const key = cardKey(row.card)
    const previous = entries.get(key)
    if (!previous) entries.set(key, { ...row })
    else if (row.pinned) previous.pinned = true
  }
  return [...entries.values()].slice(0, 200)
}

export function thbRange(offers) {
  const prices = offers.filter(row => row.currency === 'THB').map(row => row.price).sort((a, b) => a - b)
  if (!prices.length) return null
  return { low: prices[0], high: prices.at(-1), median: (prices[Math.floor((prices.length - 1) / 2)] + prices[Math.floor(prices.length / 2)]) / 2 }
}

export function thaiMarketAverage(offers) {
  const prices = offers.filter(({ kind, currency }) => currency === 'THB' && kind !== 'auctionBid')
  if (!prices.length) return null
  const average = prices.reduce((sum, { price }) => sum + price, 0) / prices.length
  return { price: Math.round(average * 100) / 100, count: prices.length }
}

export function amountInBaht(offer, rates) {
  if (!offer) return null
  if (offer.currency === 'THB') return offer.price
  const rate = rates.find(row => row.currency === offer.currency)?.thb
  return Number.isFinite(rate) && rate > 0 ? offer.price * rate : null
}

export function marketSummary(offers, rates) {
  const prices = offers.filter(offer => offer.kind !== 'auctionBid')
    .map(offer => amountInBaht(offer, rates)).filter(price => price !== null).sort((a, b) => a - b)
  if (!prices.length) return null
  const average = prices.reduce((sum, price) => sum + price, 0) / prices.length
  const thai = thaiMarketAverage(offers)
  const recommended = Math.round((thai ? thai.price * 0.7 + average * 0.3 : average) * 100) / 100
  return {
    count: prices.length, average,
    low: prices[0], high: prices.at(-1),
    median: (prices[Math.floor((prices.length - 1) / 2)] + prices[Math.floor(prices.length / 2)]) / 2,
    recommended, quickLow: recommended * 0.85, quickHigh: recommended * 0.9,
  }
}
