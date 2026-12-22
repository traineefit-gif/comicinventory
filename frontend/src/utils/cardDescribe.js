import { t } from '@/i18n'

// The line under a card product's name, built from its fields (never typed by hand):
// a single card: number · set · rarity · language; a box / pack: type · product code (or set) · units · language · EAN.
export function describeCard(kind, c) {
  if (kind === 'single') {
    return [c.card_number, c.set_code || c.set_name, c.rarity, c.language].filter(Boolean).join(' · ').slice(0, 150)
  }
  const units = c.units_per ? t(kind === 'box' ? 'cd.unitsPerBox' : 'cd.unitsPerPack', { n: c.units_per }) : ''
  return [t(kind === 'box' ? 'cd.kindBox' : 'cd.kindPack'), c.product_code || c.set_code, units, c.language, c.ean13 && 'EAN ' + c.ean13]
    .filter(Boolean).join(' · ').slice(0, 150)
}
