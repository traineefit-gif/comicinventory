import { getLang, t } from '@/i18n'

// title / author in the UI language (`base` = 'title' | 'author'); falls back to the other languages, then to the plain field
export function localized(o, base) {
  const ui = getLang() === 'ja' ? 'jp' : getLang()
  for (const l of [ui, 'en', 'th', 'jp']) if (o[`${base}_${l}`]) return o[`${base}_${l}`]
  return o[base] ?? ''
}

// a movement's item name in the UI language (books carry title_* + volume_label; cards / shelves keep the plain name)
export function movementName(m) {
  if (!(m.title_en || m.title_jp || m.title_th)) return m.name
  return localized(m, 'title') + (m.volume_label ? ` ${t('book.volume')} ${m.volume_label}` : '')
}

// a sellable set: keeps the shop's own wording but swaps the series name for the UI language
// ("Spy x Family เซ็ตพิเศษ" -> "SPY×FAMILY เซ็ตพิเศษ"). A hand-typed title that does not start with the series name stays as typed.
export function setTitle(s) {
  const series = s.title_en
  if (series && s.title.toLowerCase().startsWith(series.toLowerCase())) return localized(s, 'title') + s.title.slice(series.length)
  return s.title
}
