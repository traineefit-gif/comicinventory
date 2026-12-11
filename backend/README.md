# ฐานข้อมูล Comic Inventory

Migration `migrations/001_create_comic_inventory.sql` สร้าง schema `comic_inventory` บน PostgreSQL 15 ขึ้นไป รันครั้งเดียวบนฐานข้อมูล dev ที่สร้างไว้แล้วจากโฟลเดอร์รากของโปรเจกต์

```powershell
psql -d comic_inventory_dev -v ON_ERROR_STOP=1 -f backend/migrations/001_create_comic_inventory.sql
psql -d comic_inventory_dev -c '\dt comic_inventory.*'
```

Migration ทำงานใน transaction และสร้างเฉพาะโครงสร้างตาราง การนำเข้าข้อมูล Excel เป็นขั้นตอนแยก

## Migration 002 และข้อมูลทดสอบ

`migrations/002_frontend_support.sql` เพิ่มสิ่งที่ frontend ต้องใช้: คอลัมน์ใหม่ใน `books`/`locations`/`book_set_listings`, ตาราง `cards`, `stock_receipts`, `stock_receipt_items`, `price_history`, `stock_movements` และ view สำหรับดูข้อมูล (`v_books_stock`, `v_cards_stock`, `v_sets_stock`, `v_locations_status`) ที่คำนวณสถานะ in_stock / low_stock (≤ 5) / out_of_stock และสถานะชั้น "empty" ให้

`seeds/001_test_data.sql` ใส่ข้อมูลทดสอบชุดเดียวกับ `frontend/js/mock.js` (ตัวเลขสมมติ ISBN ส่วนใหญ่ไม่จริง) รันซ้ำได้ เพราะล้างตารางก่อนใส่ ห้ามรันบนฐานข้อมูลที่มีข้อมูลจริง

```powershell
psql -d comic_inventory_dev -v ON_ERROR_STOP=1 -f backend/migrations/002_frontend_support.sql
psql -d comic_inventory_dev -v ON_ERROR_STOP=1 -f backend/seeds/001_test_data.sql
psql -d comic_inventory_dev -c "select * from comic_inventory.v_books_stock"
```

หน้า "เซ็ต" ใช้ `book_set_listings` (ชื่อชุด, ช่วงเล่ม, จำนวนเซ็ต) ส่วนปกใน collage ดึงจาก `books.cover_url` ของเล่มใน `book_set_listing_books`

## ตารางและความสัมพันธ์

| ตาราง | หน้าที่และความสัมพันธ์ | ที่มาจาก Excel |
|---|---|---|
| `book_sets` | หนึ่งแถวต่อเรื่อง เล่มในเรื่องเดียวกันอ้างถึงรหัสเดียวกัน | `Book Set.Title(EN)` และชื่อเรื่อง JP / EN / TH จาก `stock data` |
| `books` | หนึ่งแถวต่อ ISBN หลังตรวจรายการซ้ำ เชื่อม `book_sets` เมื่อยืนยันเรื่องได้ | `stock data` เช่น ISBN, Title, Author, Publisher, `No`, `Set.`, `Year of Pub`, `Memo` |
| `locations` | รหัสชั้นหรือกล่องที่ยืนยันแล้ว ใช้ร่วมกันในตารางสต็อก | `Location` ใน `Stock Data作成中` และ `Random Book` |
| `book_inventory` | ยอดปัจจุบันต่อหนังสือและตำแหน่ง เก็บ `NULL` เมื่อยอดยังไม่ทราบ และเก็บ `0` เมื่อยืนยันว่าหมด | ตรวจความหมายของ `stock data.remain` และที่มาของตำแหน่งก่อนนำเข้า |
| `book_set_listings` | หนึ่งเรื่องมีหลายรายการลงขาย แยกตาม SKU หรือช่องทาง เก็บราคา ช่วงเล่ม และลิงก์ของแต่ละรายการ | `Book Set` เช่น `SKU`, `Volumes`, `Price Shopee`, `Price FB`, สภาพ และลิงก์ ใช้ `Raw_Data SHP` และ `Link Product` ช่วยตรวจคู่ข้อมูล |
| `book_set_listing_books` | เชื่อมรายการลงขายกับเล่มที่อยู่ในรายการนั้น จับคู่เฉพาะเล่มในเรื่องเดียวกัน | `Book Set.Volumes` และเลขเล่มใน `stock data` หลังยืนยันการจับคู่ |

## ข้อมูลที่ต้องตรวจเมื่อนำเข้า

- ISBN และ SKU เก็บเป็นข้อความ แปลง ISBN ที่ Excel เก็บเป็นตัวเลขให้เป็นรหัสเต็ม และรักษาศูนย์นำหน้าของ SKU เช่น `000051` ตรวจแถว ISBN ซ้ำก่อนรวม ส่วน SKU ใช้ค้นหาได้และไม่บังคับให้ไม่ซ้ำ เพราะไฟล์เดิมมี SKU ซ้ำ
- รวมเรื่องด้วยรหัสภายในหลังยืนยันชื่อและรายการขาย ตัวอย่าง `Noragami` เป็นเรื่องเดียวและยังเก็บรายการ SKU `000028` กับ `000901` แยกกัน ช่วงเล่มเก็บเป็นข้อความตามที่ตรวจแล้ว เซลล์ช่วงเล่มที่ Excel แปลงเป็นวันที่ต้องยืนยันก่อนเชื่อมกับเล่มจริง
- ยืนยันก่อนว่า `remain` คือยอดปัจจุบัน เก็บช่องว่างเป็นยอดที่ยังไม่ทราบ หากมีทั้งยอดรวมกับยอดแยกชั้น ให้บันทึกตามชั้นและใช้แถวที่ยังไม่ทราบตำแหน่งสำหรับจำนวนที่จัดชั้นไม่ได้เท่านั้น เพื่อป้องกันการนับซ้ำ โครงสร้างนี้กำหนดให้ยอดปัจจุบันเป็นศูนย์ขึ้นไป

ขอบเขตของ migration นี้คือทะเบียนหนังสือ ชุด รายการลงขาย ตำแหน่ง และยอดคงเหลือปัจจุบัน ข้อมูลหลัก Items ประวัติรับเข้า–ตัดออก ออเดอร์ขาย และคำขอจากอีเมลจะใช้หลักฐานและกฎของแต่ละส่วนเมื่อพัฒนาต่อ
