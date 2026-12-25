# API ของ Comic Inventory

`frontend/src/api/index.js` เรียก `/api` ที่ origin เดียวกับหน้าเว็บ ผ่าน Vite proxy ใน dev หรือ Express ใน Production ส่วน path ในตารางต่อท้าย `/api` ใช้ JSON ขนาดไม่เกิน 1 MiB

## การเข้าถึง

หน้า **ค้นหาราคาการ์ด** เรียก `POST /api/card-prices/search` โดยส่ง `name` และอาจส่ง `game`, `number`, `setCode`, `language`, `rarity`, `condition` ผลลัพธ์มี `available` และ `offers` แต่ละแหล่งพร้อมราคา สกุลเงิน ลิงก์และหมายเหตุ ปรับโมเดลค้นราคาฝั่ง Backend ได้ด้วย `CARD_PRICE_MODEL` ไฟล์สำรอง JSON ประมวลผลบนเบราว์เซอร์และบันทึกในเครื่องเท่านั้น

เมื่อตั้ง `TAVILY_API_KEY` ใน `backend/.env` ระบบใช้ Tavily Search แบบ Basic ค้นเว็บไทยและต่างประเทศแยกกัน รวมสองคำขอต่อการ์ด แล้วส่งผลค้นให้ Gemini สกัดราคาที่มีหลักฐานในคำขอเดียว ถ้าไม่มีคีย์ Tavily ระบบใช้ Google Search grounding ตามการตั้งค่าเดิม Gemini สำหรับค้นราคาอ่านคีย์จาก `CARD_PRICE_GEMINI_API_KEY` หรือ `GEMINI_API_KEY` ตามลำดับ ส่วนการอ่านรูปใช้ `GEMINI_API_KEY` เมื่อค้นอัตโนมัติไม่ได้ ยังเปิดเว็บค้นราคาด้วยข้อมูลการ์ดที่กรอกไว้ได้

เมื่อส่ง `deep: true` กับคีย์ Tavily ระบบจะค้นแบบ Basic เพิ่มหนึ่งครั้งต่อเว็บที่ยังไม่มีราคาในผลล่าสุด รวมไม่เกินห้าคำขอ แล้วส่งหลักฐานที่พบให้ Gemini สกัดในคำขอเดียว ผลค้นละเอียดใช้ซ้ำจากแคชได้ห้านาที

สำหรับ Pokémon ภาษาจีนที่มีชื่อภาษาจีนและเลขการ์ดเต็ม การค้นปกติจะค้น CardHobby เพิ่มด้วย Tavily Basic อีกหนึ่งคำขอ ระบบแสดงราคาเสนอประมูลเมื่อยืนยันจากหน้าประกาศได้ และไม่รวมราคานี้ในค่าเฉลี่ยหรือตัวเลขแนะนำ

หน้ารับเข้าการ์ดส่งรายละเอียดชีต `MD_Cards` ใน `new_card.collection` และส่งช่วงราคา แหล่งอ้างอิง ราคาแนะนำ และหมายเหตุจากชีต `MD_CardPrices` ใน `assessment` ผ่าน `POST /api/cards/receive` ราคา `sell_price` ที่ผู้ใช้กรอกถูกบันทึกเป็นราคาปัจจุบันของการ์ดและราคาในรายการรับเข้าเดียวกัน รหัส `Card_ID` ใช้รูปแบบ `C0001` จาก ID จริง ส่วนรูปที่สแกนเรียกผ่าน `GET /api/cards/:id/image`

หน้ารับเข้าการ์ดใช้ `POST /api/card-prices/identify-photo` อ่านรูปเดียวและเติมข้อมูลลงฟอร์มโดยตรง ปุ่มเจนข้อมูลเรียก `POST /api/card-prices/draft` ด้วยชื่อหรือเลขการ์ด แล้วเติมเฉพาะช่องที่ว่าง ราคาขายแนะนำจากหน้าต่างค้นราคาถูกปัดเป็นบาทเต็มเมื่อผู้ใช้เลือก ราคาประเมินเดิมยังอยู่ในข้อมูลอ้างอิง

ก่อนเปิดใช้การบันทึกรูปและข้อมูลชุดใหม่ ให้รัน migration `002_card_collection.sql` ผ่าน `npm run db:migrate` จากโฟลเดอร์ `backend` ด้วยสิทธิ์เจ้าของ schema แล้วให้สิทธิ์ runtime สำหรับตารางประเมินตาม `backend/scripts/runtime-grants.sql` Migration เพิ่มคอลัมน์และตารางเท่านั้น เวอร์ชันแอปเดิมสามารถใช้คอลัมน์เดิมได้ และนำโค้ดเวอร์ชันเดิมกลับมาใช้ได้โดยคงข้อมูลใหม่ไว้

หน้า **รับเข้าคลังการ์ด** ใช้แผงเดียวกัน ค้นทีละใบหรือประมวลผลต่อเนื่องได้สูงสุด 5 ใบต่อครั้ง การแนบรูปเรียก `POST /api/card-prices/identify-photo` ด้วย `{data}` เป็น JPEG base64 ที่ย่อจากเบราว์เซอร์แล้ว Backend ส่งภาพไปยัง Gemini เพื่ออ่านช่องข้อมูลและคืน `{available,card}` โดยไม่จัดเก็บภาพ การเลือกใช้ข้อมูลหรือราคาเฉลี่ยเป็นการกรอกแบบร่างรับเข้า ยอดจริงจะเปลี่ยนเมื่อยืนยันตะกร้ารับเข้า

| Method | Path | ผลลัพธ์ |
|---|---|---|
| GET | `/health` | 200 `{ok:true}` เมื่ออ่านคอลัมน์สำคัญของหนังสือ ชั้นวาง การเคลื่อนไหว การ์ด และราคาประเมินได้ หรือ 503 `{ok:false}` ไม่ต้องมี session |
| GET | `/session` | 200 `{name,role,jobTitle?}` พร้อมต่ออายุคุกกี้ หรือ 204 หากยังไม่ได้เข้าสู่ระบบหรือเซสชันหมดอายุ สำหรับบัญชี Google ค่า `name` คือชื่อเล่นจาก `staff_private."MD_Staff"` |
| GET | `/session/config` | รับ `X-Inventory: 1` คืน `{googleClientId,nonce}` และตั้ง challenge cookie ในโหมด Google หรือคืน `{googleClientId:null,keyLoginEnabled}` ในโหมดอื่น |
| POST | `/session/google` | รับ `{credential}` จาก Google Sign-In ตรวจ challenge และสิทธิ์พนักงาน จากนั้นคืน `{name,role,jobTitle}` และตั้ง session cookie |
| POST | `/session` | ในโหมดกุญแจ รับ `{key}` แล้วคืน `{name,role}` และตั้ง HttpOnly SameSite=Strict cookie |
| DELETE | `/session` | ยกเลิก session และล้าง cookie ตอบ 204 |

ทุกเส้นทางธุรกิจต้องมี session ส่ง `X-Inventory: 1` สำหรับคำขอที่แก้ไขข้อมูล รวมถึงการเข้าสู่ระบบ ส่ง `Content-Type: application/json` ถ้ามี body ไม่เปิดข้าม origin ห้ามส่งกุญแจใน URL ทั้ง staff และ admin ใช้ข้อมูลคลังร่วมกัน ทุกคนลบหนังสือ (`DELETE /api/books/:id`) และการ์ด (`DELETE /api/cards/:id`) ได้ การลบอื่นเฉพาะ admin วิธีจัดการบัญชีอยู่ใน [README](../README.md)

## รายการและสรุป

รายการใช้ `page` เริ่มที่ 1, `limit` สูงสุด 100, `search` และ `sort` ตามที่แต่ละ endpoint รองรับ ผลลัพธ์หลักเป็น `{items,total}` คำค้นที่มี % หรือ _ ค้นเป็นตัวอักษร

| GET | ข้อมูล |
|---|---|
| `/dashboard/summary` | `{books,cards}` แต่ละส่วนมี total และจำนวนแยกสถานะ |
| `/books` | ค้นชื่อ ผู้แต่ง ISBN มี title และ author หลายภาษา, volume_label, price, cover_url, location_id, quantity และ status |
| `/books/series/catalog` | ซีรีส์ที่มีหนังสือลงทะเบียน ค้นชื่อไทย อังกฤษ หรือญี่ปุ่น พร้อมจำนวนเล่มที่ลงทะเบียนและภาพปก |
| `/books/series/catalog/:id/books` | เล่มในซีรีส์ที่เลือก เรียงตามเลขเล่มและแบ่งหน้า พร้อม ISBN และสถานะสต็อก |
| `/cards` | ค้น title, subtitle และ categories |
| `/locations` | กรอง zone, status และค้น code หรือ zone เรียง code หรือ latest |
| `/locations/summary` | `{total,active,inactive,empty}` กรอง zone ได้ |
| `/locations/:id/books` | `{location,copies,titles,items}` มีทั้งหนังสือและการ์ด เรียงตามการเปลี่ยนแปลงล่าสุด รับ limit สูงสุด 200 |

หนังสือ การ์ด และเซ็ตเรียงด้วย latest, title หรือ quantity ได้ มี `counts` ตามผลค้นก่อนกรอง status ใช้ `not_counted` เมื่อจำนวนเป็น NULL, `out_of_stock` เมื่อเป็น 0, `low_stock` เมื่อไม่เกินเกณฑ์ และ `in_stock` เมื่อเกินเกณฑ์ ใช้ BOOK_LOW_STOCK_MAX สำหรับหนังสือและ LOW_STOCK_MAX สำหรับการ์ดกับเซ็ต

## คลังและประวัติ

| Method | Path | Request และผลลัพธ์ |
|---|---|---|
| GET | `/books/lookup?isbn=` | คืน `{found:true,book}` หรือ `{found:false,draft}` กรอกเองได้เมื่อค้นไม่พบ รับ `q` เป็นคำใบ้หรือแทน ISBN และ `refresh=1` เพื่อค้นซ้ำ |
| GET | `/books/series` | รายชื่อซีรีส์พร้อมชื่อหลายภาษา ผู้แต่ง และสำนักพิมพ์ |
| GET | `/books/shelves` | รับ id หรือ isbn คืน `{book,shelves}` แสดงตำแหน่งที่มีของมากก่อน |
| POST | `/books/receive` | `{items}` ระบุ book_id หรือ isbn สำหรับเล่มเดิม เล่มใหม่ใช้ new_book ที่มีชื่ออย่างน้อยหนึ่งภาษา ISBN ไม่บังคับ |
| POST | `/cards/receive` | `{items}` ระบุ card_id หรือ new_card ที่มี title และอาจมี subtitle, cover_url |
| POST | `/books/issue` | ระบุ book_id หรือ isbn และอาจมี location_id ใช้ `"none"` เมื่อยังไม่จัดชั้น คืน `{book_id,issued,left_on_shelf}` |
| POST | `/cards/issue` | ระบุ card_id คืน `{card_id,issued,left}` |
| GET | `/books/issues/recent` และ `/cards/issues/recent` | รายการเบิกล่าสุด `{items}` รับ limit สูงสุด 50 |
| POST | `/books/:id/count` | `{quantity}` 0–99999 คืน `{before,after,book}` การนับครั้งแรกที่ไม่เคยมียอดจะไม่สร้างรายการเคลื่อนไหว ฟิลด์ `only_if_uncounted` ต้องเป็น boolean ส่ง `only_if_uncounted: true` เพื่อปฏิเสธด้วย 409 หากเล่มถูกนับไปแล้ว |
| POST | `/books/shelve` | `{location_id,items:[{book_id,quantity}]}` ย้ายจากยอดยังไม่จัดชั้นไปยังชั้นปลายทาง ถ้าส่ง `mode: "count"` พร้อม `expected_on_shelf` และ `expected_unassigned` ของแต่ละรายการ จะบันทึก `quantity` เป็นยอดที่นับได้ของ ISBN นั้นบนชั้น โดยใช้ยอดยังไม่จัดชั้นก่อนเมื่อยอดบนชั้นเพิ่มขึ้น แล้วบันทึกส่วนต่างในประวัติ ทั้งสองโหมดทำงานใน transaction เดียว คืน 201 พร้อม `{location_id,code,units}` หรือ 409 เมื่อชั้นไม่พร้อม ยอดไม่พอ หรือยอดที่ตรวจไว้เปลี่ยนไป |
| PATCH | `/books/:id` | ส่งเฉพาะฟิลด์ที่เปลี่ยน เช่น title_en, title_th, title_jp, author_en, author_th, author_jp, publisher, volume_label, isbn, publication_year, notes, cover_url, price, quantity คืนข้อมูลเล่มล่าสุด หากไม่มีฟิลด์ที่แก้ได้จะตอบ 400 |
| POST | `/locations` | ระบุ zone เป็น มังงะ หรือ การ์ดเกม พร้อม floor, shelf_no ช่วง 1–99 และ capacity, status ถ้ามี คำนวณ code อัตโนมัติ |
| PATCH | `/locations/:id` | รับ capacity, floor หรือ status เป็น active หรือ inactive ค่า empty คำนวณจากสินค้าบนชั้น |
| DELETE | `/books/:id`, `/cards/:id`, `/locations/:id` | 204 เมื่อลบสำเร็จ หนังสือและการ์ดลบประวัติที่เกี่ยวข้องด้วย ชั้นที่ยังมีการอ้างอิงจะตอบ 409 |
| GET | `/stock-movements/summary?days=30` | จำนวนรายการ total, received, issued และร้อยละที่เปลี่ยนจากช่วงก่อนหน้า |
| GET | `/stock-movements` | กรองด้วย search, days, from, to, item_type, category, activity และ issue_channel พร้อม pagination limit สูงสุด 1000 คืน `{items,total,categories}` วันที่รูปแบบ YYYY-MM-DD มีลำดับก่อน days ช่องทางรับ `shopee`, `facebook` หรือ `none` และเลือกเฉพาะรายการเบิกออก |
| GET | `/books/pricing` | หนังสือเรียงตามซีรีส์และเล่ม สำหรับหน้าตั้งราคา `missing=1` (ค่าเริ่ม) เฉพาะเล่มที่ยังไม่มีราคา `missing=0` ทั้งหมด ค้นด้วย search (ชื่อเรื่อง ชื่อซีรีส์ ISBN) limit สูงสุด 100 คืน `{items,total,counts:{missing,all}}` แต่ละเล่มมี series_* และ series_books / series_missing |
| POST | `/books/prices` | ตั้งราคาขายและ/หรือทุนต่อเล่มหลายเล่ม `{items:[{id,price?,cost?}]}` แต่ละรายการต้องมี price หรือ cost อย่างน้อยหนึ่งค่า 1–200 รายการในธุรกรรมเดียว ราคาขายที่เปลี่ยนบันทึกลง TD_price_history (ทุนไม่มีประวัติ เหมือนการแก้ทีละเล่ม) คืน `{updated}` คือจำนวนเล่มที่เปลี่ยน 404 ถ้ามี id ที่ไม่มีอยู่ |
| POST | `/books/prices/match` | ขั้นแรกของการนำเข้าราคาจากไฟล์ `{isbns:[...]}` 1–10000 รายการ ISBN 10 หรือ 13 หลักจับคู่ได้ทั้งสองแบบ คืน `{books:{<isbn ที่ส่งมา>:{id,isbn,volume_label,title_*,series_*,price,cost}}}` ISBN ที่ไม่มีในระบบไม่อยู่ในผล อ่านอย่างเดียว การบันทึกใช้ `/books/prices` |
| POST | `/books/prices/series` | ราคาเดียวทั้งซีรีส์ `{series_id, price, only_missing}` ค่าเริ่ม only_missing=true เปลี่ยนเฉพาะเล่มที่ยังไม่มีราคา บันทึกประวัติราคาทุกเล่ม คืน `{updated}` |
| GET | `/books/price-formula` | สูตรราคาแนะนำของร้าน `{rate,step,updated_by,updated_at}` ราคาแนะนำ = ราคาปกเยน × rate ปัดขึ้นทีละ step บาท ค่าเริ่ม rate 0.3 step 5 (ใช้ค่าเริ่มเมื่อยังไม่มีตาราง SYS_settings จาก migration 016) |
| PUT | `/books/price-formula` | แอดมินเท่านั้น (403) `{rate,step}` rate มากกว่า 0 ไม่เกิน 99 ทศนิยมไม่เกิน 3 ตำแหน่ง step เป็น 1, 5 หรือ 10 บันทึกชื่อผู้แก้และเวลา คืนค่าเดียวกับ GET 503 เมื่อยังไม่ได้รัน migration 016 |
| GET | `/books/cover-prices` | `ids=1,2,3` (สูงสุด 100 เล่ม) ราคาปกญี่ปุ่นจาก openBD เป็นเยนก่อนภาษี คืน `{prices:{<book_id>: yen}}` เฉพาะเล่มที่ openBD มีราคา ใช้แนะนำราคาในหน้าตั้งราคา ไม่บันทึกลงฐาน แคชในหน่วยความจำ 12 ชั่วโมง จำกัด 60 ครั้งต่อนาทีต่อคน ถ้า `BOOK_API=off` คืน prices ว่าง |
| GET | `/deletions` | บันทึกการลบหนังสือ/การ์ด ใหม่สุดก่อน กรองด้วย item_type (`book` หรือ `card`) และ search (ชื่อ, ISBN/EAN, ผู้ลบ) พร้อม pagination limit สูงสุด 100 คืน `{items,total}` แถวถูกเขียนในธุรกรรมเดียวกับการลบ และเก็บสำเนาข้อมูลกับประวัติที่ถูกลบไว้ด้วย แต่ละแถวมี `restored_by`, `restored_at` และ `full_restore` (true เมื่อเก็บประวัติไว้ครบ) |
| POST | `/deletions/:id/restore` | กู้คืนหนังสือหรือการ์ดที่ถูกลบ พร้อมคงเหลือ ชั้นวาง ใบรับเข้า ประวัติราคา และการเคลื่อนไหวเดิม (id เดิม) ชั้นวาง/ใบรับเข้า/ซีรีส์ที่ถูกลบไปแล้วจะถูกตั้งเป็นว่าง พนักงานทุกคนกู้ได้ คืน `{id,type,rows}` 409 `already restored` เมื่อกู้ไปแล้ว หรือ `code taken` เมื่อ ISBN/EAN ซ้ำกับรายการที่มีอยู่ ต้องรัน migration 014 ก่อน |

- รับเข้า 1–200 รายการต่อบิล ทุกแถวต้องมี quantity 1–9999, cost_price ตั้งแต่ 0, sell_price มากกว่า 0 และเลือก location_id ได้ หากระบุชั้นที่ปิดหรือไม่มีอยู่จะตอบ 409 และยกเลิกทั้งบิล คืน 201 พร้อม receipt_no, titles, units, total_cost, new_books หรือ new_cards และ price_changes
- เบิกออกใช้ quantity 1–9999, unit_price ตั้งแต่ 0, purpose เป็น sale, use หรือ other และ note ไม่เกิน 100 ตัวอักษร คืน 201 เมื่อสำเร็จ การรับและเบิกใช้ราคาทศนิยมสูงสุด 2 ตำแหน่ง
- ฟอร์มเบิกออกแสดงวัตถุประสงค์ sale และ other ส่วน use ยังรองรับเพื่อความเข้ากันได้กับข้อมูลและผู้เรียกเดิม ช่องทางเป็น `issue_channel` รับ `"shopee"`, `"facebook"` หรือ `null` และส่งกลับในประวัติเบิกล่าสุดกับประวัติเคลื่อนไหว
- Movement มี id, at, activity, item_kind, category, name, quantity, note, operator และชื่อหลายภาษา ใช้ activity เพื่อแสดงเครื่องหมายเบิกออก เพราะ quantity อาจเป็นจำนวนบวก
- ข้อผิดพลาดส่ง `{error}` โดย 400 ข้อมูลผิด, 401 ต้องเข้าสู่ระบบ, 403 ไม่มีสิทธิ์หรือต้นทางไม่ตรง, 404 ไม่พบ, 409 ข้อมูลซ้ำ ติดการอ้างอิง หรือยอดไม่พอ, 413 body ใหญ่เกิน, 429 คำขอถี่เกิน (ส่ง header `RateLimit` บอกเวลาที่เหลือ; AI การ์ดจำกัดต่อพนักงานต่อนาที — ค้นราคา 8, สร้างรายละเอียด/อ่านรูป/อ่านบาร์โค้ด อย่างละ 6 — และรวมทั้งร้านไม่เกิน `AI_SHOP_LIMIT` ครั้งต่อนาที ค่าเริ่ม 40; ค้น ISBN จำกัด 60 ครั้งต่อพนักงานต่อนาที นับร่วมกันทุก instance บน Vercel), 500 ข้อผิดพลาดภายใน, 502 ผู้ให้บริการภายนอกขัดข้อง และ 503 ระบบยังไม่พร้อม
