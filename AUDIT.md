# รายงานตรวจ Comic Inventory วันที่ 15 ธันวาคม 2569

**FAIL สำหรับ Production ด้วยค่าการเชื่อมต่อปัจจุบัน** ฐานที่กำหนดในเครื่องยังขาด migration 002 และบัญชีเชื่อมต่อมีสิทธิ์สูงเกินงานของ API ตรวจฐานนี้ใน transaction แบบอ่านอย่างเดียว ไม่เปลี่ยนข้อมูล สิทธิ์ หรือ schema และไม่ได้เปิดเซิร์ฟเวอร์ทดสอบด้วยค่าลับจริง

**WARNING สำหรับ Git** โค้ดใน working tree ผ่านการทดลองสร้างจากไฟล์ที่จะนำเข้า Git แต่ index มีการลบที่ stage ไว้ก่อนเริ่มงานและยังขาดไฟล์ใหม่ที่จำเป็น ห้ามใช้เฉพาะสิ่งที่ stage อยู่เป็น release ไม่ได้ commit, push หรือ deploy

## 1. ขอบเขตและเส้นทางข้อมูล

- **PASS** สำรวจ root, ไฟล์ซ่อน, manifest, lockfile, สคริปต์, migration, tests, assets และการอ้างอิงทั้ง import ปกติและ dynamic import ตรวจไลบรารีผ่าน npm และ lockfile ไม่ได้ตรวจซอร์สทุกบรรทัดของแพ็กเกจภายนอก
- **PASS** ตรวจ 15 เส้นทางใน Vue Router และ 36 เส้นทางธุรกิจใน Express 7 กลุ่ม รวมถึง health และ session แยกต่างหาก เว็บใช้ Vue refs, guard ใน App และแสดง MainLayout เมื่อยืนยันเซสชันแล้ว การบังคับสิทธิ์อยู่ที่ API ทั้งสอง role ใช้คลังเดียวกัน เฉพาะ admin ลบได้
- **PASS** ตรวจการรับเข้า เบิก นับ จัดชั้น และประวัติผ่าน transaction, row lock, advisory lock และ FK ตรวจ SQL แบบ parameterized และรายการฟิลด์และลำดับจัดเรียงที่อนุญาต
- **WARNING** ทบทวนตาม [OWASP Top 10 ปี 2025](https://owasp.org/Top10/2025/), [Session Management](https://cheatsheetseries.owasp.org/cheatsheets/Session_Management_Cheat_Sheet.html) และ [REST Security](https://cheatsheetseries.owasp.org/cheatsheets/REST_Security_Cheat_Sheet.html) ขอบเขตเป็นการตรวจโค้ดและ regression ในสภาพแวดล้อมแยก ไม่ครอบคลุมทุกการตั้งค่าของผู้ให้บริการหรือโครงสร้างพื้นฐานจริง

## 2. ไฟล์ที่แก้และเพิ่มในรอบนี้

พาธในแต่ละแถวอยู่ใต้โฟลเดอร์ที่ระบุ รวมไฟล์ที่มีอยู่ใน working tree ก่อนเริ่มงานแม้ Git ยังไม่ได้ติดตาม

| สถานะ | ส่วน | ไฟล์และผลลัพธ์ |
|---|---|---|
| PASS | รากและคู่มือ | `.gitignore`, `README.md`, `AUDIT.md`, `backend/README.md`, `backend/.env.example`, `frontend/API.md` เพิ่มข้อยกเว้นข้อมูลลับ คู่มือ และเงื่อนไขการใช้งาน |
| PASS | backend/scripts | `audit-db.js` เพิ่มการตรวจด้วย `--runtime`, `db.js` จำกัดเวลารอ lock และ `find_thai_titles.mjs` ปฏิเสธ redirect เมื่อส่งคีย์ |
| PASS | backend/src | `app.js`, `config.js`, `middleware/access.js`, `lib/session-store.js`, `lib/http.js` ตรวจ readiness, บังคับ auth ใน production, จัดการอายุเซสชันและ response ที่เริ่มส่งแล้ว |
| PASS | backend/src/lib | เพิ่ม `book-lookup.js`, `card-prices.js`, `inventory-queries.js` แก้ `ai.js`, `validation.js`, `receipts.js` รวมการตรวจราคา การล็อกชั้นและสร้างใบรับ |
| PASS | backend/src/routes | `books.js`, `cards.js`, `card-prices.js`, `dashboard.js`, `sets.js` ลดตรรกะใน route แก้การจับคู่ชื่อที่มี % หรือ _ และตรวจ input เพิ่ม |
| PASS | frontend/src | `api/index.js`, `composables/useListPage.js`, `composables/useReceiptCart.js`, `utils/pagination.js`, `utils/preferences.js`, `utils/validation.js` รวมการโหลดหลายหน้า การตั้งค่าและตะกร้า |
| PASS | เว็บและสถานะ | `frontend/public/theme.js` และใต้ `frontend/src` ได้แก่ `i18n/index.js`, `stores/session.js`, `stores/theme.js`, `components/ActionMenu.vue`, `components/items/ItemDetail.vue` ลด listener และรองรับ Web Storage ที่ใช้ไม่ได้ |
| PASS | frontend/src/views | `Receive.vue`, `CardReceive.vue`, `Issue.vue`, `CardIssue.vue`, `Reports.vue` ตรวจตะกร้าและแยกกรณีโหลดประวัติไม่ได้ออกจากกรณีไม่มีรายการ |
| PASS | tests | backend เพิ่มหรือแก้ `api.test.js`, `card-prices.test.js`, `google-session.test.js`, `session.test.js` และ frontend เพิ่มหรือแก้ `pagination.test.js`, `receipt-cart.test.js`, `validation.test.js` |

## 3. ไฟล์ที่ลบและสิ่งที่เก็บไว้

- **PASS** รอบนี้ไม่ลบ source, test, migration, seed หรือรูปภาพ ไม่พบโมดูลใน src ที่แยกขาดจากจุดเริ่มต้นหลังรวมการโหลดแบบ dynamic ไฟล์ build, cache, SQLite, XLSX, dump และค่าลับถูกกันออกจาก Git การ build สร้าง dist ใหม่สำหรับทดสอบ
- **WARNING** ก่อนเริ่มงานมีการ stage ลบ `backend/seeds/001_test_data.sql`, `backend/seeds/002_fill_details.sql`, `frontend/src/api/mock.js` และลบ `frontend/src/composables/useCardSearch.js` ใน working tree แล้ว ไม่เปลี่ยนสถานะเดิม ตรวจเจตนาของการลบก่อน commit โดยเฉพาะ seed ทั้งสอง

## 4. โครงสร้างหลังปรับ

**PASS** คงสองแพ็กเกจเดิม เว็บเรียกผ่าน `frontend/src/api` ไปยัง `/api` ที่ origin เดียวกัน ใช้ composables สำหรับสถานะร่วมและ utils สำหรับการแบ่งหน้าและค่าตั้งเบราว์เซอร์ ฝั่ง API แยก middleware, routes, lib, pool และ scripts โดย Dashboard ใช้ SQL ร่วมกับรายการหนังสือและการ์ดโดยตรง ดู [โครงสร้างและการติดตั้ง](README.md) และ [สัญญา API](frontend/API.md)

## 5. ผลตรวจความปลอดภัยและข้อมูล

| ระดับ | สถานะ | สิ่งที่พบและการจัดการ |
|---|---|---|
| Critical | PASS | ไม่พบกรณีระดับนี้ในส่วนที่ตรวจ ผลนี้จำกัดตามขอบเขตการทดสอบ |
| High | FAIL | บัญชีฐานที่ตั้งไว้เป็นเจ้าของตารางคลังทั้ง 11 ตาราง มี CREATE, CREATEDB, CREATEROLE, BYPASSRLS และ REPLICATION อ่านข้อมูลบุคคลและแก้ข้อมูลพนักงานได้ ต้องแยก role และเอาข้อมูลรับรองเจ้าของออกจาก process เว็บ ตรวจ role membership ด้วย |
| High | PASS | เดิมเซสชันไม่มีวันหมดอายุฝั่ง server เพิ่มอายุสูงสุด 720 ชั่วโมงและเวลาว่าง 168 ชั่วโมง ปรับได้ผ่าน env ผู้ใช้เดิมเริ่มนับจากการอัปเกรด SQLite ครั้งแรก ทดสอบอัปเกรด รีสตาร์ต หมดอายุ ออกจากระบบ และการถอนสิทธิ์แล้ว |
| High ด้านความพร้อม | FAIL | ฐานที่ตั้งไว้มี issue_channel และ RLS พนักงาน 5 ตาราง แต่พบคอลัมน์การ์ดใหม่ 0 จาก 9 และไม่มี TD_card_price_assessments ทำให้บันทึกการ์ดรูปแบบใหม่ไม่ได้ health check รุ่นนี้จะตอบ 503 จนโครงสร้างพร้อม |
| Medium | PASS | เดิมตรวจ health แค่ MD_books เพิ่มการตรวจโครงสร้าง 001–002 ปฏิเสธ production ที่ไม่มีวิธีล็อกอิน และเพิ่มคำสั่งตรวจสิทธิ์ก่อนเปิดบริการ |
| Medium | PASS | การรับเข้าระบุชั้นที่ถูกปิดหลังเปิดฟอร์มได้ ปัจจุบันตรวจและล็อกชั้นที่เลือกก่อนออกใบรับ คืน 409 และยกเลิกทั้งบิลหากใช้ไม่ได้ ปฏิเสธชนิดข้อมูลผิดใน only_if_uncounted และคำขอแก้หนังสือที่ไม่มีฟิลด์ที่แก้ได้ |
| Medium | PASS | ปิดการตาม redirect ของคำขอที่แนบคีย์ผู้ให้บริการ ตรวจ URL ปกจากแหล่งภายนอก และทดสอบการไม่ส่งรายละเอียดข้อผิดพลาดภายในกลับไปยังผู้เรียก |
| Medium | WARNING | การลบหนังสือ การ์ด หรือเซ็ตด้วยสิทธิ์ admin ลบประวัติที่เกี่ยวข้องตามพฤติกรรมเดิม ต้องยืนยันนโยบายเก็บประวัติและการกู้คืนก่อนเปิดสิทธิ์ |
| Medium | WARNING | ประวัติราคาการ์ดเก็บในโปรไฟล์เบราว์เซอร์ร่วมกันและคงอยู่หลัง logout ใช้โปรไฟล์แยกหากต้องการจำกัดการมองเห็น ห้ามใส่ข้อมูลส่วนตัวในคำค้นและรูปที่ส่งไปบริการภายนอก |
| Low | PASS | ปรับการแสดงผลเมื่อ storage ถูกปิด การยกเลิกโหลด และการลงทะเบียน listener ชั่วคราว เพิ่ม ignore สำหรับไฟล์เซสชันและข้อมูลลับ |

**PASS** ฐานที่ตั้งไว้เป็น PostgreSQL 17 มี 11 ตาราง 4 views 28 indexes, 11 PK, 18 FK, 6 UNIQUE และ 26 CHECK ใน schema คลัง ไม่พบ constraint ที่ยังไม่ validated หรือกลุ่มซ้ำใน ISBN ที่มีค่า รหัสชั้น คู่เล่มและชั้น หรือเลขใบรับ ไม่พบ grant โดยตรงของ PUBLIC, anon, authenticated ที่ตรวจ ผลนี้ไม่รับรองสิทธิ์ที่สืบทอดหรือความปลอดภัยของ Data API ทั้งหมด

**PASS** ตรวจ pattern ที่พบบ่อยและเทียบค่าลับที่ใช้อยู่กับไฟล์ผู้สมัครเข้า Git, build และประวัติ Git ในเครื่อง 1 commit ไม่พบค่าลับจริงตรงกัน ไฟล์ `backend/.env`, CA และฐานเซสชันจริงยังอยู่เฉพาะเครื่องและถูก ignore

**WARNING** การค้นหาด้วย pattern ไม่ครอบคลุมทุกรูปแบบและไม่ได้ตรวจ remote ที่ไม่มีในเครื่อง หากพบการเผยแพร่ภายหลัง ให้เพิกถอนและออกคีย์ใหม่ก่อน ประเมินการใช้งานย้อนหลังและประสานผู้ดูแลก่อนเปลี่ยนประวัติ Git

## 6. Dependencies

**PASS** ไม่เปลี่ยนเวอร์ชัน package หรือ lockfile ในรอบนี้ ตรวจ direct dependencies จาก imports, CSS, Vite และสคริปต์แล้ว ติดตั้งด้วย npm ci จาก lockfile v3 ทั้งสองชุดได้ รวม backend แบบ omit dev ผล npm audit เป็น 0 รายการทั้งสองชุด ณ เวลาตรวจ

**WARNING** npm แจ้ง deprecated ที่ `node-domexception@1.0.0` ผ่าน google-auth-library → gaxios → node-fetch → fetch-blob รอตรวจรุ่น upstream ที่เลิกใช้แพ็กเกจนี้ ไม่บังคับ override และไม่ปิดคำเตือน

## 7. ผลทดสอบที่รัน

ใช้ Windows, Node 24.19.0, npm 11.17.0 และ PostgreSQL 18.1 แยกบน loopback พร้อม role เจ้าของและ runtime คนละบัญชี ใช้ข้อมูลจำลองทั้งหมดสำหรับการเขียน

| สถานะ | รายการ | ผล |
|---|---|---|
| PASS | สภาพก่อนแก้ | backend 11 และ frontend 7 รายการผ่าน รวม integration กับ PostgreSQL |
| PASS | ชุดหลังแก้ | backend 13/13 และ frontend 10/10 ไม่มี skip รวมทดสอบซ้ำจากสำเนาไฟล์ที่ Git รับได้โดยไม่มี .env จริง |
| PASS | API และฐานข้อมูล | ทดสอบรับเข้า เบิกพร้อมกัน นับ จัดชั้น แก้ ลบ ค้นหา ราคาการ์ด รายการซีรีส์ เซ็ต ประวัติ รายงานผ่าน API ตรวจ rollback เมื่อมีรายการผิด และเลขใบรับ |
| PASS | การควบคุมสิทธิ์ | ตรวจ 401/403, origin, X-Inventory, คุกกี้ Secure/HttpOnly/SameSite, ขนาด JSON 413, rate limit 429, SQL search ที่มีอัญประกาศและ wildcard, HTML เป็นข้อความ, SVG escaping และ 500/503 แบบไม่เปิดรายละเอียด |
| PASS | Google และพนักงานจำลอง | จำลองตัวตรวจ ID token และแหล่งข้อมูลเพื่อตรวจ audience ที่ส่งให้ไลบรารี, nonce, replay, ปฏิเสธคนที่ไม่รู้จัก, ลดสิทธิ์และระงับบัญชี ทดสอบนำเข้า XLSX จำลอง 5 ชีต ปฏิเสธรอบซ้ำ และทดสอบ role จริงใน PostgreSQL แยกที่อ่านคอลัมน์ล็อกอินได้แต่ SELECT ทั้งตารางพนักงานหรือข้อมูลส่วนบุคคลไม่ได้ |
| PASS | Chrome 159 ผ่าน Playwright | เปิด 15 เส้นทางที่ 1366×900 และ 390×844 ไม่พบ console error หรือหน้าเกินความกว้างหน้าจอ ทดสอบเข้าออกระบบ รับหนังสือและการ์ด ค้นหา HTML เปลี่ยนภาษา กดสลับธีม ดาวน์โหลด PNG/PDF และ retry หลังจำลอง response ผิดรูปแบบ ทดสอบปิด Web Storage บนจอเล็ก จำลอง CSS จาก Google Fonts |
| PASS | Static checks และ build | Vite production build, git diff --check, ESLint 10 กับ vue-eslint-parser แยกนอกโครงการ 121 ไฟล์ ตรวจ unused vars, undefined, duplicate keys, unreachable และ constant binary expressions โครงการใช้ JavaScript ไม่มีคำสั่ง TypeScript หรือ ESLint ที่กำหนดเอง |
| PASS | เริ่ม production ในเครื่อง | HTTP server ใช้ dist ที่สร้างใหม่ ตรวจ / และ health ได้ 200, books ไม่มีเซสชันได้ 401, พาธไฟล์ลับและ schema ได้ 404, ส่ง HSTS, ปฏิเสธการเริ่มเมื่อไม่ตั้ง auth และตอบ 503 เมื่อทดสอบกับ baseline ที่ยังไม่ลง migration |
| PASS | Migration และ recovery | ติดตั้งใหม่ รันซ้ำและอัปเกรด baseline ผ่าน 12 ตาราง 4 views 29 indexes และ 19 FK ทดสอบ pg_dump/pg_restore ลงฐานว่างแล้วให้สิทธิ์ใหม่ ผลก่อนและหลังกู้ตรงกันที่หนังสือ 4 รายการ ใบรับ 20 ใบ ประวัติ 4 แถวและยอดรวม 4 เล่ม runtime check ผ่านทั้งคู่ |
| FAIL | ฐานที่ตั้งอยู่ในเครื่อง | `npm run db:audit --prefix backend -- --runtime` ออกด้วยรหัส 1 จากสิทธิ์สูง สิทธิ์พนักงานและ migration ไม่ครบ |
| NOT TESTED | บริการจริงและอุปกรณ์ | Google Sign-In กับบัญชีจริง การตรวจลายเซ็นกับ Google จริง บริการ AI/ตลาด/อัตราแลกเปลี่ยนภายนอกจริง กล้อง เครื่องสแกน เครื่องพิมพ์ โทรศัพท์จริง เบราว์เซอร์อื่น โหลดพร้อมกันระดับ production และทุกปุ่มทุกรูปแบบข้อมูล |
| NOT TESTED | ระบบปลายทาง | HTTPS proxy จริง การแจ้งเตือน log, PITR และกู้คืนฐานจริง ไม่มีการ deploy |

ไม่มีการสมัครสาธารณะ รหัสผ่านผู้ใช้ในแอป Pinia หรือ JWT/refresh token ที่แอปออกเอง Google ใช้ ID token ผ่านไลบรารี ส่วนเซสชันใช้คุกกี้สุ่มและเก็บเฉพาะ hash ของ token ใน SQLite

## 8–10. งานคงเหลือ การตั้งค่า และการตัดสินใจก่อน deploy

1. **FAIL** สำรองฐานและลองกู้ลง staging ก่อน ตรวจความเข้ากันได้ของ 001–003 โดยเฉพาะ 002 และการถอนสิทธิ์ใน 003 ขออนุมัติก่อนเปลี่ยนฐานจริง แยกบัญชี owner กับ runtime ตาม [คู่มือฐาน](backend/README.md) เปลี่ยน DATABASE_URL ของ process เว็บและตรวจ `--runtime` ซ้ำ
2. **WARNING** ตรวจ diff ทั้งที่ stage และยังไม่ stage พร้อมไฟล์ใหม่ทั้งหมด ตรวจ seed ที่หายไป เก็บค่าลับใน secret manager และใช้ checkout สะอาดทดสอบอีกครั้งก่อนปล่อยรุ่น
3. **WARNING** ตั้ง NODE_ENV, APP_ORIGIN แบบ HTTPS, CA, วิธีล็อกอิน, อายุเซสชัน, ที่เก็บ SQLite ถาวรและ proxy ตาม [README](README.md) รันหนึ่ง process จนกว่าจะมี shared store สำหรับ session, challenge และ rate limit เลือกบริการข้อมูลภายนอกตามนโยบายร้าน
4. **NOT TESTED** ทดสอบ staging ด้วย role จริง ตรวจ Google และอุปกรณ์ ระบบแจ้งเตือน การปกปิดข้อมูลใน logs การเก็บประวัติ และเวลาที่กู้ระบบได้จริง
5. **FAIL** ยังไม่ควรเปิด production จนกว่ารายการฐานข้อมูลจะผ่านและยืนยันเส้นทางใช้งานจริงบน staging
