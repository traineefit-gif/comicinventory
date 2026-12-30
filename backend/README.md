# PostgreSQL และการดูแลข้อมูล

`schema.sql` เป็น baseline v1 สำหรับ PostgreSQL 15+ โดยใช้ `UNIQUE NULLS NOT DISTINCT` ตารางอยู่ใน `"DB_comic_inventory"` ตัวอักษรใหญ่เล็กมีผล

| ตาราง | การใช้งาน |
|---|---|
| MD_book_sets, MD_books | ซีรีส์และเล่ม เชื่อมด้วย book_set_id เก็บ ISBN เป็นข้อความ ให้เป็น NULL ได้ |
| MD_book_set_listings, MD_book_set_listing_books | รายการขายเป็นเซ็ตและตารางเชื่อมกับเล่ม มี composite FK ตรวจว่าอยู่ในเรื่องเดียวกัน |
| MD_locations, TD_book_inventory | ชั้นและยอดรายเล่มต่อชั้น คู่ book_id กับ location_id ต้องไม่ซ้ำ แม้ยังไม่ระบุชั้น |
| MD_cards | การ์ดมีชั้นหลักหนึ่งตำแหน่งและยอดในแถวเดียว |
| TD_stock_receipts, TD_stock_receipt_items | ใบรับกับรายการย่อย ระบุหนังสือหรือการ์ดอย่างใดอย่างหนึ่งเท่านั้น |
| TD_card_price_assessments | หนึ่งผลประเมินต่อรายการรับการ์ด อ้าง receipt_item_id และลบตามรายการรับ |
| TD_price_history, TD_stock_movements | ประวัติราคาและการรับ เบิก ปรับยอด รวมถึงการอ้างอิงผู้ปฏิบัติงาน |

API ใช้ SD_locations_status แสดงชั้นว่าง ส่วน SD_books_stock, SD_cards_stock และ SD_sets_stock เป็น views ใน baseline เกณฑ์ใน views เหล่านี้อาจต่างจาก API โดยเฉพาะยอด NULL และเกณฑ์ low stock ใช้ API เป็นหลักสำหรับหน้าเว็บ

## ข้อมูลนำเข้า

เก็บ ISBN และ SKU เป็นข้อความเพื่อรักษาศูนย์นำหน้า ยืนยัน ISBN ที่ Excel เก็บเป็นตัวเลขและตรวจซ้ำก่อนนำเข้า SKU อาจซ้ำตามช่องทางขาย ยืนยันช่วงเล่มที่ Excel แปลงเป็นวันที่ก่อนจับคู่ ห้ามรวมยอดทั้งเรื่องกับยอดรายชั้นซ้ำ ค่า NULL หมายถึงยังไม่นับและ 0 หมายถึงนับแล้วหมด สคริปต์ `find_thai_titles.mjs` ใช้บริการภายนอกและมีโหมด apply ที่เขียนฐาน ให้ทบทวน JSON ผลค้นและสำรองก่อนใช้

## สิทธิ์และเครือข่าย

- สร้าง LOGIN role ใหม่ด้วยระบบจัดการฐาน ใช้ NOSUPERUSER, NOCREATEDB, NOCREATEROLE, NOREPLICATION, NOBYPASSRLS ไม่เป็น owner หรือสมาชิก role ที่มีสิทธิ์สูง ให้ CONNECT เฉพาะฐานที่ต้องใช้ ตรวจสิทธิ์ที่สืบทอดจาก PUBLIC ด้วย
- บัญชีสำหรับเว็บ: ให้เจ้าของฐานรัน [runtime-grants.sql](scripts/runtime-grants.sql) ใน Supabase SQL Editor (รันซ้ำได้) จะได้ role `inventory_runtime` ที่ไม่มีสิทธิ์สร้าง/ลบตาราง ไม่ผ่าน RLS อ่านได้เฉพาะคอลัมน์ login ของ `MD_Staff` และแก้หรือลบบันทึกการลบกับประวัติเคลื่อนไหวไม่ได้ จากนั้นตั้งรหัสผ่านด้วย `ALTER ROLE inventory_runtime WITH LOGIN PASSWORD '...'` (ห้าม commit รหัส) แล้วตั้ง `DATABASE_URL` บน Vercel เป็น pooler URL ที่ใช้ผู้ใช้ `inventory_runtime.<project-ref>` ส่วน migration การนำเข้าพนักงาน และ staff-admin ยังใช้บัญชีเจ้าของเหมือนเดิม
- หากใช้ Supabase ให้นำ CA ที่ตรวจสอบแล้วจาก [Database Settings](https://supabase.com/docs/guides/platform/ssl-enforcement) ไปไว้ใน secret mount แล้วตั้ง `DB_CA_FILE` หรือใช้ไฟล์ local `backend/supabase-ca.crt` ที่ถูก ignore ห้ามปิดการตรวจ TLS หากเปลี่ยน CA ให้ทดสอบการต่อใหม่ก่อนสลับ
- จำกัดเครือข่ายและตรวจว่า schema ไม่ได้ถูกเปิดผ่าน Data API ให้ผู้ใช้นอกระบบ `db:audit` ใช้ BEGIN READ ONLY รายงานสิทธิ์บางส่วน จำนวนวัตถุและข้อมูลซ้ำโดยไม่แสดงแถวสินค้า ตรวจ ACL และ role membership กับผู้ดูแลอีกครั้ง
- รัน `npm run db:audit --prefix backend -- --runtime` ด้วยค่าจริงของ process เว็บ คำสั่งนี้อ่านอย่างเดียวและส่ง exit code 1 หากพบสิทธิ์เกิน ข้อมูลซ้ำบางคีย์ constraint ที่ยังไม่ validated หรือโครงสร้างสำคัญขาด ตรวจว่ามี `issue_channel` คอลัมน์การ์ดครบ 9 รายการ ตารางประเมินและ RLS ของพนักงาน 5 ตาราง ตรวจ role membership, สิทธิ์รายคอลัมน์, policy และการเขียนด้วยบัญชี runtime บน staging เพิ่มเติม คำสั่งนี้ตรวจตัวบ่งชี้สำคัญและไม่ได้เปรียบเทียบ schema ทั้งหมด
- Pool สูงสุด 10 connections ต่อ process รอเชื่อมต่อ 8 วินาที จำกัด statement 20 วินาที และ idle ใน transaction 30 วินาที ตรวจให้สอดคล้องกับโควตาของผู้ให้บริการ

## การเปลี่ยนเวอร์ชัน

1. สำรองและกู้ลงฐานแยกก่อนเสมอ ใช้ `db:migrate` สำหรับติดตั้ง v1 บนฐานใหม่หรือเทียบคอลัมน์และชื่อ constraint บนฐานเดิม การตรวจ baseline ครอบคลุมคอลัมน์และชื่อ constraint ที่ใช้เป็นรายการตรวจสอบ
2. ใช้สคริปต์ [001](migrations/001_issue_channel.sql) เพิ่มช่องทางเบิก [002](migrations/002_card_collection.sql) เพิ่มข้อมูลการ์ดและราคาประเมิน [003](migrations/003_staff_directory.sql) สร้างตารางพนักงาน เปิด RLS และถอนสิทธิ์กลุ่ม API ตามที่ระบุ ตรวจผลกระทบต่อ role อื่นก่อนรัน ระบบใช้สคริปต์ตามลำดับทุกครั้ง ไม่มีตารางบันทึกเวอร์ชัน ให้บันทึก commit และผลตรวจควบคู่กับการปล่อยรุ่น ตั้ง lock timeout 5 วินาทีรวมถึงการรอ advisory lock
3. เริ่มจากการเปลี่ยนแปลงที่แอปรุ่นก่อนยังใช้งานได้ จากนั้นตรวจจำนวนแถว เงื่อนไข และ regression กรณีล้มเหลวให้ rollback transaction หรือสลับกลับไปใช้แอปรุ่นก่อนและฐานกู้คืนที่ผ่านการตรวจ
4. `db:reset` เป็นคำสั่งทำลาย schema สำหรับฐานพัฒนาที่ทิ้งได้เท่านั้น ปฏิเสธหากไม่มีการยืนยันชื่อฐาน, ไม่ใช่ IP loopback, ชื่อไม่จบด้วย _dev หรือ _test หรือ NODE_ENV ไม่ใช่ development ห้ามใช้ผ่าน tunnel หรือใน production

## เซสชัน SQLite

ก่อนอัปเกรด หยุด process ที่ใช้ไฟล์และสำรองไฟล์เซสชันแบบสอดคล้องกันในพื้นที่จำกัดสิทธิ์ [session-store.js](src/lib/session-store.js) เพิ่ม `issued_at` และ `last_seen` แบบ nullable ใน transaction เดียวเมื่อยังไม่มี นับอายุแถวเดิมที่ไม่มีเวลาจากการอัปเกรดครั้งแรก หากย้อนรุ่น แอปเดิมยังเขียนสองคอลัมน์เดิมได้ แต่รุ่นเดิมไม่บังคับอายุเซสชัน เพื่อป้องกันเซสชันที่ถูกเพิกถอนกลับมาใช้งาน ให้ตั้ง `SESSION_DB_PATH` ใหม่และบังคับล็อกอินใหม่เมื่อกู้ระบบ ห้ามเผยแพร่ไฟล์นี้ในเว็บหรือ Git

## Backup และ recovery

กำหนด RPO/RTO ตามธุรกิจ เปิด automated backup และ PITR หากผู้ให้บริการรองรับ เข้ารหัสไฟล์ แยกสิทธิ์และสถานที่เก็บจากเครื่องแอป ใช้ service profile หรือ secret ของ libpq สำหรับคำสั่งด้านล่าง ตั้งตัวแปรให้ตรงกับฐานต้นทาง ฐานว่างที่จะกู้คืน และพาธนอก repository

```powershell
pg_dump -Fc --no-owner --no-acl -d $env:SOURCE_DB -f $env:BACKUP_PATH
pg_restore --exit-on-error --single-transaction --no-owner --no-acl -d $env:EMPTY_RESTORE_DB $env:BACKUP_PATH
```

กู้เฉพาะฐานใหม่ ทบทวนสิทธิ์และเจ้าของแยกต่างหากเพราะ dump นี้ไม่เก็บ ACL ตั้ง DATABASE_URL ไปยังฐานกู้คืน ตรวจ `db:audit` เปรียบเทียบจำนวนรายการ ยอดและประวัติ แล้วลองระบบด้วยบัญชี runtime ก่อนสลับปลายทาง เก็บฐานเดิมไว้จนยืนยันผลและบันทึกเวลาที่กู้ได้จริง

## แก้โปรไฟล์พนักงาน (เฉพาะ dev, ใช้ในเครื่องเท่านั้น)

`npm run staff-admin --prefix backend` เปิดหน้าแก้ `staff_private."MD_Staff"` ที่ http://localhost:5180 (ไม่ deploy ขึ้นเว็บจริง)

1. ใส่ `DEV_EMAILS=อีเมล1,อีเมล2` ใน `backend/.env` เฉพาะบัญชี Google ของ dev ที่ให้เข้าได้
2. เพิ่ม `http://localhost:5180` ใน **Authorized JavaScript origins** ของ OAuth client เดียวกับ `GOOGLE_CLIENT_ID`
3. แก้ได้เฉพาะข้อมูลงาน (ชื่อ อีเมล ตำแหน่ง แผนก สิทธิ์ สถานะ วันที่) ไม่อ่านหรือแก้ `MD_PersonInfo` ไม่มีการลบ ให้เปลี่ยน `Status` เป็น `Resigned` แทน
4. ทุกการแก้บันทึกใน `backend/.data/staff-admin.log` (ใคร แก้ใคร ช่องไหน) เว็บคลังเห็นสิทธิ์และสถานะใหม่ภายในประมาณ 30 วินาที

เครื่องมือนี้ฟังเฉพาะ 127.0.0.1 และไม่ยอมเริ่มเมื่อ `NODE_ENV=production`

## รายงานการขาย

หน้า `/sales` และ `/sales/shopee` อ่านจากตาราง `TD_sales_records` (migration 017) ซึ่งนำเข้าจาก `รายงานการขาย_Comic.xlsx` และ `Comic_selling.xlsx` ที่โฟลเดอร์ราก ไฟล์ทั้งสองไม่เข้า Git

```powershell
npm run db:import-sales --prefix backend              # ตรวจไฟล์อย่างเดียว
npm run db:import-sales --prefix backend -- --apply   # แทนที่ข้อมูลเดิมทั้งหมดใน transaction เดียว
```

การเทียบกับเมล Shopee จับคู่ใหม่จาก `TD_shopee_orders` ทุกครั้งที่เปิดหน้า (แคช 1 นาที) จึงไม่ต้องนำเข้าใหม่เมื่อมีเมลเพิ่ม

## ประวัติเบิกย้อนหลัง

ยอดขาย Shopee ก่อนวันเริ่มตัดสต็อก (`CUT_SINCE` ใน `src/lib/shopee-cut.js`) บันทึกเป็นประวัติเบิกได้โดยไม่เปลี่ยนจำนวนสต็อก (`TD_stock_movements.history_only`, migration 018) ข้อมูลมาจาก `ตรวจจับคู่เบิกย้อนหลัง_Comic.xlsx` ที่โฟลเดอร์ราก ซึ่งไม่เข้า Git ต้องรัน `db:migrate` ก่อนขึ้นโค้ดที่อ่านคอลัมน์นี้

```powershell
npm run db:import-history --prefix backend               # ตรวจไฟล์อย่างเดียว
npm run db:import-history --prefix backend -- --apply    # แทนที่รายการย้อนหลังเดิมทั้งหมดใน transaction เดียว
npm run db:import-history --prefix backend -- --remove   # ลบรายการย้อนหลังทั้งหมด
```

การ์ดในชีต "ต้องจับคู่เอง" จับคู่กับ `MD_cards` เองจากรหัสชุด (เช่น `[OP-09]`) และชนิดกล่องหรือซอง ต้องมีสินค้านั้นในระบบก่อน

ปุ่มตัดสต็อกและคืนสต็อกไม่นับรายการเหล่านี้ และคำสั่งซื้อที่บันทึกย้อนหลังแล้วตัดสต็อกซ้ำไม่ได้
