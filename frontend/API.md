# API ที่ frontend เรียกใช้ (ต้องให้ backend เป็นผู้ทำ)

Dev server proxy `/api` ไปที่ `VITE_API_TARGET` (ดู `.env.example`)

| Method | Path | Response |
|---|---|---|
| GET | `/api/dashboard/summary` | `{ books: Counts, cards: Counts, total_change_pct?, in_stock_change_pct? }` โดย `Counts` = `{ total, in_stock, low_stock, out_of_stock }` (หน้าหลังรวมหนังสือกับการ์ดเข้าด้วยกันและแสดงตัวเลขแยกใต้ยอดรวม) |
| GET | `/api/books?search=&status=all\|in_stock\|low_stock\|out_of_stock&sort=latest\|title\|quantity&page=1&limit=10` | `{ items: Book[], total, counts: { all, in_stock, low_stock, out_of_stock } }` (`counts` ไม่สนใจ `status` ใช้แสดงตัวเลขบนแท็บ) |
| DELETE | `/api/books/:id` | `204` |
| GET | `/api/books/lookup?isbn=` | หน้ารับเข้าคลัง: พบ ISBN → `{ found: true, book }` โดย `book` = Book + `{ isbn, price (THB), location_id, location_code }`; ไม่พบ → `{ found: false, draft }` โดย `draft` = `{ source: "set"\|"ai"\|"manual", title_raw?, volume_label?, cover_url?, title_jp/en/th, author_jp/en/th, publisher }` (backend ยิง Book API ด้วย ISBN → เทียบกับ `book_sets`: ถ้าเป็นเรื่องเดิม `source=set` ใช้ชื่อ/ผู้แต่ง/สำนักพิมพ์เดิม, ถ้าเป็นเรื่องใหม่ `source=ai` ให้ AI แปลและเติม, ถ้า Book API ไม่พบ `source=manual`) |
| GET | `/api/books/series` | `[{ label, title_jp, title_en, title_th, author_jp, author_en, author_th, publisher }]` ใช้ทำ autocomplete เลือกเรื่องเดิม |
| POST | `/api/books/receive` body `{ items: [{ isbn, quantity, cost_price, sell_price, location_id\|null, new_book\|null }] }` | `{ receipt_no, titles, units, total_cost, new_books, price_changes }` ต้องทำใน transaction เดียว: (1) สร้าง `books` ของเล่มใหม่จาก `new_book` = `{ title_jp/en/th, author_jp/en/th, publisher, volume_label, cover_url }` (2) บันทึกใบรับเข้าแยกตามรอบบิล พร้อม `cost_price` ต่อเล่ม (3) บวก `book_inventory` ตามชั้นวางที่ระบุ + บันทึก stock-movements `receive` (4) ถ้า `sell_price` ต่างจากราคาเดิม เขียน `price_history` |
| GET | `/api/locations/:id/books?limit=6` | `{ location: { id, code, zone, status, capacity }, copies, titles, items: [{ kind: book\|card, id, isbn, cover_url, volume_label, quantity, title, title_jp/en/th }] }` หนังสือในชั้น (ล่าสุดก่อน) `copies` = จำนวนเล่มรวม, `titles` = จำนวนช่องที่ใช้ (1 เรื่อง/เล่ม = 1 ช่อง) เทียบกับ `capacity` (migration 004, ค่าเริ่มต้น 20) |
| GET | `/api/books/shelves?isbn=` | `{ book, shelves: [{ location_id, code, zone, quantity }] }` หนังสือที่ลงทะเบียนแล้ว พร้อมชั้นที่มีของ (มากไปน้อย); `404` ถ้ายังไม่ลงทะเบียน |
| POST | `/api/books/issue` body `{ isbn, quantity, unit_price, purpose: sale\|use\|other, note?, location_id? }` | `{ book_id, issued, left_on_shelf }` ตัดสต็อกจากชั้นที่ระบุ (ไม่ระบุ = ชั้นที่มีมากสุด) + บันทึก stock-movements `issue` พร้อมราคาและวัตถุประสงค์ (migration 003); `409` ถ้าของไม่พอ |
| GET | `/api/books/issues/recent?limit=5` | `{ items: [{ id, at, quantity, unit_price, purpose, operator, isbn, cover_url, volume_label, title }] }` |
| GET | `/api/book-sets/summary` | `{ total, in_stock, low_stock, out_of_stock }` |
| GET | `/api/book-sets?search=&status=all\|in_stock\|low_stock\|out_of_stock&sort=latest\|title\|quantity&page=1&limit=10` | `{ items: BookSet[], total, counts: { all, in_stock, low_stock, out_of_stock } }` (`counts` ไม่สนใจ `status` ใช้แสดงตัวเลขบนแท็บ) |
| POST | `/api/book-sets` body `{ title, volume_range, quantity }` | `BookSet` ที่สร้างแล้ว |
| DELETE | `/api/book-sets/:id` | `204` |
| GET | `/api/locations/summary` | `{ total, active, inactive, empty }` |
| GET | `/api/locations?search=&status=all\|active\|inactive\|empty&sort=code\|latest&page=1&limit=12` | `{ items: Location[], total }` |
| POST | `/api/locations` body `{ code, zone, status }` | `Location` ที่สร้างแล้ว (รหัสซ้ำให้ตอบ `409`) |
| DELETE | `/api/locations/:id` | `204` |
| GET | `/api/stock-movements/summary?days=30` | `{ received, issued, total, received_change_pct?, issued_change_pct?, total_change_pct? }` (นับจำนวนรายการในช่วง `days` วัน เทียบกับช่วงก่อนหน้า; การ์ด "สินค้าทั้งหมด" ในหน้านี้ใช้ข้อมูลจาก `/api/dashboard/summary` เหมือนหน้าหลัก) |
| GET | `/api/stock-movements?search=&days=30&from=&to=&item_type=books\|cards&category=&activity=receive\|issue\|set\|shelve&page=1&limit=6` | `{ items: Movement[], total, categories: string[] }` (`from`/`to` เป็นวันที่ `YYYY-MM-DD` และมาก่อน `days`; `categories` ใช้เติมตัวเลือกหมวดหมู่) |
| GET | `/api/cards?search=&status=all\|in_stock\|low_stock\|out_of_stock&sort=latest\|title\|quantity&page=1&limit=5` | `{ items: Card[], total, counts: { all, in_stock, low_stock, out_of_stock } }` (การ์ดเดี่ยว นับเป็น "ใบ") |
| DELETE | `/api/cards/:id` | `204` |

`Book` = `{ id, title, volume, categories?: string[], cover_url?: string|null, quantity: number|null, status: "in_stock"|"low_stock"|"out_of_stock" }`

`Card` = `{ id, title, subtitle?, categories?, cover_url?, quantity, status }` (รูปแบบเดียวกับ Book แต่ไม่มี `volume`)

`BookSet` = `{ id, title, volume_range, covers: string[] (ปกเล่มในเซ็ต ใช้ทำภาพรวม), quantity, status }`

`Location` = `{ id, code, zone, status: "active"|"inactive"|"empty", image_url?: string }` (ตาราง `locations` ปัจจุบันมีแค่ `code` ต้องเพิ่มคอลัมน์ `zone` และ `status` และต้องคำนวณ "ว่าง" จากยอดใน `book_inventory`)

`Movement` = `{ id, at (ISO 8601), activity, item_kind: "books"|"cards", category, name, quantity: number|null (+ รับเข้า, − เบิกออก, null = ไม่มีจำนวน), note, operator }` (ยังไม่มีตารางประวัติรับเข้า/เบิกออกใน migration ต้องออกแบบเพิ่ม)

- `status` และเกณฑ์ "สต็อกต่ำ" ให้ backend เป็นผู้กำหนด
- `search` ค้นชื่อเรื่อง ผู้แต่ง หมวดหมู่ และ ISBN (หน้ารับเข้าคลังใช้ค้นหาเล่มด้วยชื่อ/ISBN; `Book` ในผลต้องมี `isbn`)
- ฟิลด์ที่ไม่มี (`categories`, `cover_url`, `*_change_pct`) UI จะซ่อนหรือแสดง placeholder

## สถานะ

endpoint ทั้งหมดข้างบนทำเสร็จแล้วที่ `backend/src/routes/` (Express + pg) และ migration `002` เพิ่มตาราง/คอลัมน์ที่เอกสารนี้เคยระบุว่าขาดครบแล้ว วิธีรันดู [README.md](../README.md) ที่โฟลเดอร์ราก

ข้อตกลงที่ backend ใช้เพิ่มเติม
- `status` ของหนังสือ/การ์ด/เซ็ตคำนวณจากจำนวน: 0 = `out_of_stock`, ไม่เกิน `LOW_STOCK_MAX` (ค่าเริ่มต้น 5) = `low_stock`
- `Location.status` ที่เป็น `empty` คำนวณจากยอดคงเหลือ ไม่ได้เก็บในตาราง (สร้างชั้นด้วย `empty` จะบันทึกเป็น `active`)
- "เซ็ต" (`/api/book-sets`) คือรายการลงขาย `book_set_listings` ปกใน `covers` ดึงจากเล่มที่ผูกไว้
- `GET /api/stock-movements` รับ `limit` ได้สูงสุด 1000 (หน้ารายงานใช้) ส่วน endpoint อื่นสูงสุด 100
- ผิดพลาดตอบเป็น `{ "error": "..." }` โดย `409` = รหัสซ้ำ หรือถูกใช้งานอยู่ (เช่น ลบชั้นวางที่ยังมีสต็อก), `400` = ข้อมูลไม่ถูกต้อง
