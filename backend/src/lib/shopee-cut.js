import { pickBooks, volumesOf } from './shopee-match.js'

// Stock cut from Shopee sales (ตัดสต็อกจากคำสั่ง Shopee): what to issue for one order line.
// Nothing here touches the database; the route decides and a person confirms before stock changes.

// Orders before CUT_SINCE are never cut: they belong to the move from the old stock app. They can only be written
// down as history (history_only movements, scripts/import-history.js), which leaves the stock as it is.
export const CUT_SINCE = '2026-12-14' // the day the shop's stock went into the system
export const cutStart = () => new Date(CUT_SINCE + 'T00:00:00+07:00')

// The note every Shopee issue carries; the issue page writes the same one when opened from an order,
// so an order cut by hand there counts as cut here too.
export const cutNote = (orderSn) => `Shopee ${orderSn}`
// Putting a cut order back on the shelf: the note says why. cancelled = Shopee cancelled it after the cut,
// bounced = the parcel came back undelivered (ตีกลับ), customer = the buyer sent it back (ลูกค้าคืน).
export const RETURN_REASONS = { cancelled: 'ยกเลิก', bounced: 'ตีกลับ', customer: 'ลูกค้าคืน' }
export const returnNote = (orderSn, reason = 'cancelled') => `Shopee ${orderSn} (${RETURN_REASONS[reason]})`
// the reason of a return note, or null
export const returnReason = (note) => {
  const m = /\(([^)]+)\)$/.exec(note ?? '')
  return (m && Object.keys(RETURN_REASONS).find((k) => RETURN_REASONS[k] === m[1])) || null
}

const CARD = /การ์ด|pok[eé]mon card|trading card/i

// line total split over n copies in satang, so every unit price has at most 2 decimals and they add up
export function splitPrice(total, n) {
  const satang = Math.round(Number(total) * 100)
  if (!(n > 0) || !Number.isFinite(satang)) return []
  const base = Math.floor(satang / n)
  return Array.from({ length: n }, (_, i) => (base + (i < satang % n ? 1 : 0)) / 100)
}

// item: { name, option, quantity, price } from the email
// set: the series matchSet found (or null)
// books: that series' books [{ id, volume_label, stock (null = never counted), changed_at }]
// orderedAt: when the order was placed (ISO string)
// → { kind, books: [{ book_id, volume_label, copies, unit_price, stock, changed_after, ok }], missing, checked }
export function suggestLine(item, set, books, orderedAt) {
  const qty = Math.max(1, Number(item.quantity) || 1)
  if (CARD.test(item.name ?? '')) return { kind: 'card', books: [], missing: [], checked: false }
  if (!set) return { kind: 'no_match', books: [], missing: [], checked: false }
  const volumes = volumesOf(item.name, item.option)
  const picked = pickBooks(books, volumes)
  if (!picked.books.length) return { kind: volumes ? 'not_in_inventory' : 'volume_unknown', books: [], missing: picked.missing, checked: false }

  // the option names what was bought; a range in the listing name with no option is a whole set sold as one
  const fromOption = volumesOf('', item.option)
  const kind = picked.missing.length ? 'partial'
    : fromOption?.length || picked.books.length === 1 ? 'exact' : 'set'
  const copies = picked.books.length * qty
  const prices = splitPrice(Number(item.price ?? 0) * qty, copies)
  const at = orderedAt ? Date.parse(orderedAt) : NaN
  const out = picked.books.map((b, i) => {
    const changedAfter = Boolean(b.changed_at && Number.isFinite(at) && Date.parse(b.changed_at) > at)
    const unit = prices.slice(i * qty, (i + 1) * qty)
    return {
      book_id: b.id, volume_label: b.volume_label, cover_url: b.cover_url ?? null, copies: qty,
      unit_price: Math.round(unit.reduce((s, p) => s + p, 0) / qty * 100) / 100,
      stock: b.stock, changed_after: changedAfter,
      ok: b.stock != null && b.stock >= qty,
    }
  })
  // ticked by default only when nothing needs a person's eye
  const checked = kind === 'exact' && out.every((b) => b.ok && !b.changed_after)
  return { kind, books: out, missing: picked.missing, checked }
}
