// Reads Shopee (Thailand) order notification emails into a plain order record.
// Input is the email subject and its HTML (or plain text) body, as Apps Script sends them.
// Only order facts are kept: number, status, items, amounts and the other party's Shopee username.
// Addresses, phone numbers and other personal details in the email are never returned.

const THAI_MONTHS = ['ม.ค.', 'ก.พ.', 'มี.ค.', 'เม.ย.', 'พ.ค.', 'มิ.ย.', 'ก.ค.', 'ส.ค.', 'ก.ย.', 'ต.ค.', 'พ.ย.', 'ธ.ค.']
const EN_MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec']

const ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' }
function decodeEntities(s) {
  return s.replace(/&(#x[0-9a-f]+|#\d+|\w+);/gi, (m, e) => {
    if (e[0] === '#') {
      const code = e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10)
      return Number.isFinite(code) && code > 0 && code < 0x110000 ? String.fromCodePoint(code) : m
    }
    return ENTITIES[e.toLowerCase()] ?? m
  })
}

// HTML or plain text -> one line of text with single spaces
export function bodyText(body) {
  let s = String(body ?? '')
  if (/<[a-z!/][^>]*>/i.test(s)) {
    s = s.replace(/<(style|script|head)[^>]*>[\s\S]*?<\/\1>/gi, ' ')
      .replace(/<br\s*\/?>|<\/(p|div|tr|td|th|h\d|li|table)>/gi, '\n')
      .replace(/<[^>]+>/g, ' ')
  }
  return decodeEntities(s).replace(/[\s ​]+/g, ' ').trim()
}

const money = (s) => {
  if (s == null) return null
  const n = Number(String(s).replace(/[,\s]/g, ''))
  return Number.isFinite(n) ? n : null
}
const amountAfter = (text, label) => money(text.match(new RegExp(label + '\\s*:?\\s*฿\\s*(-?[\\d,]+(?:\\.\\d+)?)'))?.[1])

// "25 ก.ย. 2026 13:31:28" | "28/09/2026 13:55:54" | "14 Dec 2026 16:16:09"; Bangkok time (UTC+7)
export function parseShopeeDate(s) {
  if (!s) return null
  let d, mo, y, rest
  let m = s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})\s*(.*)$/)
  if (m) [, d, mo, y, rest] = m
  else if ((m = s.match(/^(\d{1,2})\s*(\S+?)\s*(\d{4})\s*(.*)$/))) {
    [, d, , y, rest] = m
    const name = m[2].toLowerCase()
    const i = THAI_MONTHS.indexOf(m[2]) >= 0 ? THAI_MONTHS.indexOf(m[2]) : EN_MONTHS.indexOf(name.slice(0, 3))
    if (i < 0) return null
    mo = i + 1
  } else return null
  let year = Number(y)
  if (year > 2400) year -= 543 // Buddhist era
  const [, hh = '0', mm = '0', ss = '0'] = String(rest ?? '').match(/^(\d{1,2}):(\d{2})(?::(\d{2}))?/) ?? []
  const date = new Date(Date.UTC(year, Number(mo) - 1, Number(d), Number(hh) - 7, Number(mm), Number(ss)))
  return Number.isNaN(date.getTime()) ? null : date.toISOString()
}

// status from the subject line; falls back to the body for wording Shopee changes often
function statusOf(subject, text) {
  const s = subject + ' ' + text.slice(0, 400)
  if (/ยกเลิก/.test(s)) return 'cancelled'
  if (/ถึงเวลาจัดส่ง/.test(s)) return 'to_ship'
  if (/ถูกจัดส่งแล้ว|จัดส่งแล้ว/.test(s)) return 'shipped'
  if (/ได้รับรายการสินค้า|ได้รับสินค้าแล้วหรือยัง/.test(s)) return 'delivered'
  if (/สำเร็จ|เสร็จสมบูรณ์|โอนเงิน.*เรียบร้อย/.test(subject)) return 'completed'
  if (/ยืนยัน/.test(s)) return 'confirmed'
  return 'other'
}

// One order line: "1. <name> [ตัวเลือกสินค้า: <option>] จำนวน: <qty> ราคา: ฿<price>".
// The option may be empty ("ตัวเลือกสินค้า: จำนวน: 1"), so it must never run past the line's own "จำนวน:".
const ITEM = /(?:^|\s)\d{1,3}\.\s*(.+?)\s+(?:ตัวเลือกสินค้า:\s*((?:(?!จำนวน:).)*?)\s*)?จำนวน:\s*(\d+)\s+ราคา:\s*฿\s*([\d,]+(?:\.\d+)?)/g

export function parseShopeeEmail({ subject = '', body = '' } = {}) {
  subject = bodyText(subject)
  const text = bodyText(body)
  const orderSn = (subject.match(/#([0-9A-Z]{10,20})\b/) ?? text.match(/หมายเลขคำสั่งซื้อ:?\s*#?([0-9A-Z]{10,20})\b/))?.[1]
  if (!orderSn) return null
  const seller = text.match(/ผู้ขาย:\s*(\S+)/)?.[1] ?? null
  const direction = seller ? 'purchase' : 'sale'
  const buyer = subject.match(/จากผู้ซื้อ\s+(\S+)/)?.[1]
    ?? text.match(/(?:ไปยังผู้ซื้อ|เมื่อผู้ซื้อ)\s+(\S+)/)?.[1]
    ?? subject.match(/ยกเลิกโดย\s*(?:ร้าน\s*)?(\S+)/)?.[1]
    ?? null

  // items sit between the order date and the totals
  const start = text.search(/วันที่สั่งซื้อ/)
  const endAt = text.search(/ยอดรวมค่าสินค้า/)
  const block = text.slice(Math.max(0, start), endAt > start ? endAt : undefined)
    .replace(/^วันที่สั่งซื้อ:?\s*\S+(?:\s+\S+\s+\d{4})?\s+\d{1,2}:\d{2}(?::\d{2})?/, ' ')
    .replace(/ผู้ขาย:\s*\S+/, ' ')
  const items = []
  for (const m of block.matchAll(ITEM)) {
    const option = (m[2] ?? '').trim()
    items.push({ name: m[1].trim().slice(0, 300), option: option.slice(0, 120) || null, quantity: Number(m[3]), price: money(m[4]) })
  }

  const dateText = text.match(/วันที่สั่งซื้อ:?\s*(\d{1,2}(?:\/\d{1,2}\/\d{4}|\s*\S+?\s*\d{4})\s+\d{1,2}:\d{2}(?::\d{2})?)/)?.[1]
  return {
    order_sn: orderSn,
    direction,
    status: statusOf(subject, text),
    counterparty: (direction === 'purchase' ? seller : buyer)?.replace(/[^\w.-]/g, '').slice(0, 60) || null,
    cod: /ชำระเงินปลายทาง/.test(subject + text.slice(0, 300)),
    ordered_at: parseShopeeDate(dateText),
    items,
    subtotal: amountAfter(text, 'ยอดรวมค่าสินค้า'),
    shipping: amountAfter(text, 'ค่าจัดส่งสินค้า'),
    total: amountAfter(text, 'ยอดที่ต้องชำระทั้งหมด'),
    subject: subject.slice(0, 300),
  }
}
