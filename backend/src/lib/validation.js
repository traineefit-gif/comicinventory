import { HttpError, toId } from './http.js'

export function numeric(value) {
  if (typeof value === 'number') return value
  return typeof value === 'string' && /^\d+(?:\.\d+)?$/.test(value.trim()) ? Number(value) : NaN
}

export function text(value, max = 300) {
  if (value == null) return ''
  if (typeof value !== 'string' || value.trim().length > max || value.includes('\0')) throw new HttpError(400, 'invalid text')
  return value.trim()
}

export function httpUrl(value, field) {
  const url = text(value, 2048)
  if (!url) return null
  if (!/^https?:\/\/\S+$/i.test(url) || !URL.canParse(url) || new URL(url).username || new URL(url).password) {
    throw new HttpError(400, `invalid ${field}`)
  }
  return url
}

export const coverUrl = value => httpUrl(value, 'cover_url')

export function money(value, max = 99999999.99) {
  const n = numeric(value)
  if (!(n >= 0 && n <= max) || Number(n.toFixed(2)) !== n) throw new HttpError(400, 'invalid price')
  return n
}

function quantityOf(value) {
  const quantity = numeric(value)
  if (!Number.isInteger(quantity) || quantity < 1 || quantity > 9999) throw new HttpError(400, 'quantity must be 1-9999')
  return quantity
}

export function receiptItems(body, kind, fields) {
  const items = body?.items
  if (!Array.isArray(items) || !items.length || items.length > 200) throw new HttpError(400, 'items required (1-200)')
  return items.map(it => {
    if (!it || typeof it !== 'object' || Array.isArray(it)) throw new HttpError(400, 'invalid item')
    const quantity = quantityOf(it.quantity)
    const cost = money(it.cost_price, 9999999999.99)
    const price = money(it.sell_price, kind === 'book' ? 9999999999.99 : 99999999.99)
    if (!price) throw new HttpError(400, 'sell_price must be positive')
    const loc = it.location_id === '' || it.location_id == null ? null : toId(it.location_id)
    return { quantity, cost, price, loc, ...fields(it) }
  })
}

export function issueFields(body) {
  const { quantity, unit_price, purpose, note, issue_channel = null } = body ?? {}
  if (!['sale', 'use', 'other'].includes(purpose)) throw new HttpError(400, 'invalid purpose')
  if (issue_channel !== null && !['shopee', 'facebook'].includes(issue_channel)) throw new HttpError(400, 'invalid issue channel')
  return { quantity: quantityOf(quantity), price: money(unit_price), purpose, note: text(note, 100) || null, issueChannel: issue_channel }
}
