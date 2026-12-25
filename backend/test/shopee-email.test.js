import assert from 'node:assert/strict'
import { test } from 'node:test'
import { parseShopeeDate, parseShopeeEmail } from '../src/lib/shopee-email.js'

// made-up emails shaped like Shopee's HTML (no real orders or customers)
const html = (lines) => '<html><head><style>p{}</style></head><body>' + lines.map((l) => `<div>${l}</div>`).join('') + '</body></html>'

test('to-ship sale with several items', () => {
  const o = parseShopeeEmail({
    subject: 'ถึงเวลาจัดส่งสินค้าหมายเลข #2612180AAAAAA1 แล้ว!',
    body: html(['เรียน คุณ demo_shop,', 'คำสั่งซื้อหมายเลข #2612180AAAAAA1 ได้รับการยืนยันการชำระเงินเรียบร้อยแล้ว. กรุณาจัดส่งสินค้าไปยังผู้ซื้อ demo_buyer ลูกค้าควรได้รับสินค้า',
      'หมายเลขคำสั่งซื้อ:', '#2612180AAAAAA1', 'วันที่สั่งซื้อ:', '18 ธ.ค. 2026 07:30:48',
      '1. [มังงะ] Demo Title', 'ตัวเลือกสินค้า:', 'เล่ม 4', 'จำนวน:', '2', 'ราคา:', '฿1,100',
      '2. Another Book', 'จำนวน:', '1', 'ราคา:', '฿95',
      'ยอดรวมค่าสินค้า:', '฿2,295', 'ค่าจัดส่งสินค้า:', '฿0', 'ยอดที่ต้องชำระทั้งหมด:', '฿2,295']),
  })
  assert.equal(o.order_sn, '2612180AAAAAA1')
  assert.equal(o.direction, 'sale')
  assert.equal(o.status, 'to_ship')
  assert.equal(o.counterparty, 'demo_buyer')
  assert.equal(o.ordered_at, '2026-12-18T00:30:48.000Z')
  assert.deepEqual(o.items, [
    { name: '[มังงะ] Demo Title', option: 'เล่ม 4', quantity: 2, price: 1100 },
    { name: 'Another Book', option: null, quantity: 1, price: 95 },
  ])
  assert.deepEqual([o.subtotal, o.shipping, o.total], [2295, 0, 2295])
})

test('an empty option does not swallow the next item', () => {
  const o = parseShopeeEmail({
    subject: 'คำสั่งซื้อชำระเงินปลายทาง #2612150DDDDDD4 จากผู้ซื้อ demo_buyer ถูกยืนยันแล้ว',
    body: html(['วันที่สั่งซื้อ:', '15/12/2026 20:31:55',
      '1. [มังงะ] Demo Set. 1-2 เล่มจบ', 'ตัวเลือกสินค้า:', '', 'จำนวน:', '1', 'ราคา:', '฿170',
      '2. [มังงะ] Other Book 1 เล่มจบ', 'ตัวเลือกสินค้า:', '', 'จำนวน:', '1', 'ราคา:', '฿80',
      '3. Third', 'ตัวเลือกสินค้า:', 'เล่ม 2', 'จำนวน:', '3', 'ราคา:', '฿60',
      'ยอดรวมค่าสินค้า:', '฿430']),
  })
  assert.deepEqual(o.items, [
    { name: '[มังงะ] Demo Set. 1-2 เล่มจบ', option: null, quantity: 1, price: 170 },
    { name: '[มังงะ] Other Book 1 เล่มจบ', option: null, quantity: 1, price: 80 },
    { name: 'Third', option: 'เล่ม 2', quantity: 3, price: 60 },
  ])
})

test('cash-on-delivery confirmation and cancellation', () => {
  const cod = parseShopeeEmail({ subject: 'คำสั่งซื้อชำระเงินปลายทาง #26121500BBBBB2 จากผู้ซื้อ demo_buyer ถูกยืนยันแล้ว', body: html(['วันที่สั่งซื้อ:', '15/12/2026 20:31:55', '1.', 'Set Box', 'จำนวน:', '1', 'ราคา:', '฿609']) })
  assert.equal(cod.status, 'confirmed')
  assert.equal(cod.cod, true)
  assert.equal(cod.counterparty, 'demo_buyer')
  assert.equal(cod.ordered_at, '2026-12-15T13:31:55.000Z')
  const cancel = parseShopeeEmail({ subject: 'คำสั่งซื้อหมายเลข #26121200CCCCC3 ถูกทำการยกเลิกโดย demo_buyer', body: html(['วันที่สั่งซื้อ:', '12/12/2026 19:09:22']) })
  assert.equal(cancel.status, 'cancelled')
  assert.equal(cancel.counterparty, 'demo_buyer')
})

test('purchases from another shop are marked as purchase', () => {
  const o = parseShopeeEmail({ subject: 'คำสั่งซื้อ #26092800DDDDD4 ถูกจัดส่งแล้ว', body: html(['วันที่สั่งซื้อ:', '28/09/2026 13:55:54', 'ผู้ขาย:', 'demo_supplier', '1.', 'Shelf bracket', 'จำนวน:', '10', 'ราคา:', '฿29']) })
  assert.equal(o.direction, 'purchase')
  assert.equal(o.status, 'shipped')
  assert.equal(o.counterparty, 'demo_supplier')
  assert.equal(o.items[0].quantity, 10)
})

test('non-order emails and dates', () => {
  assert.equal(parseShopeeEmail({ subject: 'Flash sale 12.12', body: '<p>โปรโมชั่น</p>' }), null)
  assert.equal(parseShopeeDate('25 ก.ย. 2569 13:31:28'), '2026-09-25T06:31:28.000Z')
  assert.equal(parseShopeeDate('14 Dec 2026 16:16:09'), '2026-12-14T09:16:09.000Z')
})
