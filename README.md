# Comic Inventory

ระบบจัดการคลังหนังสือการ์ตูนและการ์ดเกมร่วมกันในร้านเดียว รองรับภาษาไทย อังกฤษ ญี่ปุ่น มีหน้ารับเข้า เบิกออก นับสต็อก จัดการชั้นวางและชุดหนังสือ ค้นหาด้วย ISBN ดูประวัติ และพิมพ์รายงาน

| ส่วน | เทคโนโลยี |
|---|---|
| Web | Vue 3, Vue Router 5 แบบ hash, Vue refs, Vite 8, Tailwind CSS 4, BarcodeDetector, ZXing และ pdf-lib สำหรับ QR และ PDF |
| API | Node.js 22.13+ แนะนำ Node 24, Express 5, pg, Helmet, express-rate-limit, google-auth-library, read-excel-file และ node:sqlite |
| ฐานข้อมูล | PostgreSQL 15+ ใช้ schema `"DB_comic_inventory"` ตัวพิมพ์ต้องตรงกัน |

## โครงสร้าง

```text
backend/
  schema.sql            baseline v1 เฉพาะโครงสร้าง
  migrations/           001 ช่องทางเบิก, 002 ข้อมูลการ์ดและราคา, 003 ข้อมูลพนักงาน
  scripts/              ตรวจฐาน ตั้งฐาน สิทธิ์ runtime และเครื่องมือผู้ดูแล
  src/
    server.js           เปิดและปิด HTTP server
    app.js              middleware, REST API, static frontend
    config.js           ตั้งค่าแอป
    database-config.js  URL และ TLS
    db.js               connection pool และ transaction
    middleware/         session, origin, role และ rate limit
    routes/             dashboard, books, cards, card-prices, sets, locations, movements
    lib/                ตรวจข้อมูล คำสั่ง SQL ร่วม ใบรับ ยอดคงเหลือ เซสชัน ISBN และราคาการ์ด
  test/                 Node test runner
frontend/
  public/               รูป hero และการตั้งธีมก่อนแสดงผล
  src/
    api/                ตัวเรียก /api
    router/ layouts/ views/ components/
    stores/ composables/ utils/ i18n/ assets/
  test/                 ฟอร์ม ตะกร้า แบ่งหน้า SVG และข้อมูลตลาดการ์ด
```

ดู [API](frontend/API.md) · [คู่มือฐานข้อมูล](backend/README.md) · [ผลตรวจและข้อจำกัด](AUDIT.md)

## ติดตั้งและตั้งค่า

ติดตั้ง Node, npm และ PostgreSQL พร้อมเครื่องมือ `createdb`, `psql`, `pg_dump`, `pg_restore` ใช้คำสั่งจากโฟลเดอร์รากใน PowerShell

```powershell
npm ci --prefix backend
npm ci --prefix frontend
if (!(Test-Path backend/.env)) { Copy-Item backend/.env.example backend/.env }
if (!(Test-Path frontend/.env)) { Copy-Item frontend/.env.example frontend/.env }
```

ตั้งค่าใน `backend/.env` สำหรับเครื่องพัฒนา หรือใช้ secret manager ของระบบปลายทาง ห้ามนำไฟล์จริงเข้าระบบ Git

| ตัวแปร | วิธีใช้ |
|---|---|
| `DATABASE_URL` | PostgreSQL URL ของฐานเป้าหมาย ใส่ชื่อผู้ใช้และข้อมูลรับรองผ่านระบบจัดการความลับ เข้ารหัส URL ส่วนที่มีอักขระพิเศษ |
| `DB_CA_FILE` | ตำแหน่งไฟล์ CA ที่เชื่อถือได้เมื่อผู้ให้บริการใช้ CA เฉพาะ การเชื่อมต่อข้ามเครื่องบังคับตรวจ TLS และชื่อโฮสต์ รวมถึงเมื่อ URL เดิมมี `sslmode=no-verify` ให้แก้ URL เป็น `sslmode=verify-full` |
| `NODE_ENV`, `HOST`, `PORT` | พัฒนาใช้ `development`, `127.0.0.1`, `3000` เปิด Production ด้วย `production` เสมอ หากไม่ได้กำหนด mode คำสั่ง `npm start` ถือเป็น production |
| `APP_ORIGIN` | Production ต้องกำหนด origin แบบ HTTPS เช่น `https://inventory.example.org` ไม่มี path หรือ / ต่อท้าย |
| `GOOGLE_CLIENT_ID` | ใช้ Google Sign-In กับข้อมูลใน `staff_private."MD_Staff"` ของฐานที่กำหนดใน `DATABASE_URL` |
| `STAFF_XLSX_PATH` | ใช้กับคำสั่งนำเข้าเท่านั้น ค่าเริ่มต้นคือ `DB_Staff.xlsx` ที่โฟลเดอร์หลัก |
| `AUTH_USERS` | ใช้สำหรับโหมดกุญแจเข้าใช้งานเมื่อเว้น `GOOGLE_CLIENT_ID` ว่าง |
| `TRUST_LOOPBACK_PROXY` | เปิด `true` เฉพาะเมื่อ proxy ที่เชื่อถือได้บน loopback เขียนทับ X-Forwarded-For และปิดทางเข้าตรงจากภายนอก |
| `SESSION_DB_PATH` | พาธสำหรับจัดเก็บเซสชัน SQLite ค่าเริ่มต้น `backend/.data/sessions.sqlite` ใช้ตำแหน่งที่เขียนได้และเก็บข้อมูลข้ามการรีสตาร์ต |
| `SESSION_MAX_HOURS`, `SESSION_IDLE_HOURS` | จำนวนเต็ม 1–8760 ชั่วโมง ค่าเริ่มต้น 720 ชั่วโมงหลังล็อกอิน และ 168 ชั่วโมงหลังใช้งานครั้งล่าสุด ตามลำดับ |
| `LOW_STOCK_MAX`, `BOOK_LOW_STOCK_MAX` | เกณฑ์การ์ด/เซ็ตและหนังสือ ค่า fallback ในโค้ด 5 และ 1 ตัวอย่างตั้งหนังสือเป็น 0 เพื่อให้เล่มเดียวถือว่ามีของ |
| `BOOK_API` | `off` ปิด Open Library และ openBD ซึ่งรับ ISBN หนังสือ การปิด AI แยกต่างหาก |
| `GEMINI_API_KEY`, `ANTHROPIC_API_KEY`, `AI_PROVIDER`, `AI_MODEL` | เว้นคีย์ว่างเพื่อกรอกเอง หากเปิด AI อาจส่ง ISBN คำค้น ข้อมูลหนังสือ และรายชื่อซีรีส์สูงสุด 300 รายการไปยังผู้ให้บริการ ตรวจนโยบายข้อมูลและค่าใช้จ่ายก่อนเปิด |
| `CARD_PRICE_GEMINI_API_KEY`, `CARD_PRICE_MODEL`, `TAVILY_API_KEY` | ตัวเลือกค้นราคาการ์ด โดยใช้ `GEMINI_API_KEY` หากไม่ได้แยกคีย์ คำค้นอาจส่งไปบริการค้นหาและเว็บตลาด รูปที่ขอวิเคราะห์จะส่งไป Gemini ตรวจนโยบายและงบก่อนเปิด |
| `VITE_API_TARGET` | ตั้งที่ `frontend/.env` สำหรับปลายทาง proxy ใน dev |

## เตรียมฐานข้อมูล

สร้างฐานพัฒนาใหม่หากยังไม่มี แล้วตั้ง `DATABASE_URL` ให้ชี้ฐานนี้ก่อนทำขั้นต่อไป ตรวจชื่อและโฮสต์ด้วยตนเองเมื่อใช้ไฟล์ .env ที่มีอยู่

```powershell
createdb comic_inventory_dev
npm run db:migrate --prefix backend
npm run db:audit --prefix backend
```

`db:migrate` สร้าง baseline v1 สำหรับฐานใหม่ หรือตรวจคอลัมน์กับชื่อ constraint ในฐานเดิม แล้วใช้ migration 001–003 ตามลำดับใน transaction เดียว ฐานใหม่ไม่มีข้อมูลตัวอย่าง ต้องมี 002 สำหรับรับการ์ดพร้อมรูปและราคา และ 003 สำหรับ Google Sign-In ดู [สิทธิ์ การสำรองและกู้คืน](backend/README.md)

## พัฒนาและทดสอบ

เปิดสองเทอร์มินัลแล้วรันแยกกัน

```powershell
npm run dev --prefix backend
npm run dev --prefix frontend
```

เปิด http://localhost:5173 หน้าเว็บเรียก `/api` ที่ origin เดียวกัน Vite ส่งต่อไปยัง Express ตั้ง `GOOGLE_CLIENT_ID` หรือ `AUTH_USERS` เพื่อเข้าสู่ระบบและใช้งานทุกหน้าของคลัง กล้องต้องใช้ HTTPS หรือ localhost และสิทธิ์จากผู้ใช้

```powershell
npm test --prefix frontend
npm test --prefix backend
npm audit --prefix backend
npm audit --prefix frontend
npm run build --prefix frontend
```

ชุด integration ข้ามอัตโนมัติถ้าไม่มี `TEST_DATABASE_URL` เตรียมฐานทดสอบเปล่าชั่วคราวที่ติดตั้ง baseline และ migration ทั้งหมดแล้ว ใช้ `127.0.0.1` และชื่อจบด้วย `_test` ไม่มี query string กำหนดตัวแปรใน process ก่อนรัน `npm test --prefix backend` เท่านั้น ชุดนี้สร้าง แก้ไข และลบเฉพาะรายการจำลองผ่าน API มีใบรับและซีรีส์จำลองตกค้างได้ จึงควรแยกจากงานปกติ

## บัญชีและสิทธิ์

### Google Sign-In สำหรับพนักงาน

1. ใน Google Cloud Console ตั้งค่า Google Auth Platform และสร้าง OAuth client ประเภท **Web application** เพิ่ม `http://localhost` และ `http://localhost:5173` ใน **Authorized JavaScript origins** สำหรับทดสอบ เพิ่ม HTTPS origin ของเว็บจริงใน Production หากใช้ External แบบ Testing ให้เพิ่มบัญชีทดสอบในหน้า Audience ด้วย [คู่มือตั้งค่า Google Sign-In](https://developers.google.com/identity/gsi/web/guides/get-google-api-clientid)
2. ใส่ Client ID ใน `GOOGLE_CLIENT_ID` ที่ `backend/.env` แล้วเริ่ม backend ใหม่ เปิด `http://localhost:5173` หรือ URL จริงแล้วกดปุ่ม Google ระบบใช้ Client ID เพียงค่าเดียว
3. ผู้ใช้ต้องเลือกบัญชี Gmail หรือ Google Workspace ที่ Google ยืนยันอีเมลแล้วและตรงกับ `Email` ใน `staff_private."MD_Staff"` โดยมี `Status` เป็น `Available` ระบบใช้ `Authority` ค่า `Admin` หรือ `Owner` เป็น `admin` และให้สิทธิ์ `staff` กับพนักงานรายอื่น เมนูบัญชีแสดง `NickName` และ `JobTitle` ส่วนชื่อผู้ปฏิบัติงานในประวัติใช้ชื่อจากข้อมูลพนักงานฝั่ง backend
4. เมื่อตั้งฐานข้อมูลใหม่ ให้รัน `npm run db:import-staff --prefix backend` ด้วยบัญชีเจ้าของ schema เพื่อนำเข้าครั้งแรก คำสั่งนี้ใช้ไฟล์ `DB_Staff.xlsx` ที่โฟลเดอร์หลัก หรือพาธจาก `STAFF_XLSX_PATH` ตารางที่มีข้อมูลอยู่แล้วจะคงข้อมูลเดิมไว้

ใน Supabase ให้เลือก **Table Editor → staff_private → MD_Staff** เพื่อแก้ชื่อเล่น ตำแหน่ง หรือสถานะ Backend อ่านใหม่ทันทีเมื่อมีการล็อกอินผ่าน Google และอัปเดตเซสชันเดิมในการตรวจครั้งถัดไปหลังแคชหมดอายุภายใน 30 วินาที ข้อมูลทั้ง 5 ชีตอยู่ใน schema `staff_private` คอลัมน์ `Password` เก็บไว้ในไฟล์ต้นฉบับ

### กุญแจเข้าใช้งาน

1. รัน `npm run access-key --prefix backend` ใน terminal ส่วนตัวหนึ่งครั้งต่อผู้ใช้ เก็บกุญแจสุ่ม 256 บิตที่แสดงครั้งเดียวไว้ใน password manager ส่งผ่านช่องทางปลอดภัย ห้ามใช้รหัสผ่านที่คิดขึ้นเองแทนกุญแจสุ่ม
2. ตั้ง `AUTH_USERS` เป็น JSON array เช่น `[{"name":"operator-01","role":"admin","hash":"<SHA-256 hex 64 ตัวจากคำสั่ง>"}]` ใช้เฉพาะค่า hash และชื่อผู้ปฏิบัติงานที่ไม่ซ้ำกัน หากใช้ไฟล์ .env ครอบ JSON ทั้งก้อนด้วย single quotes
3. `staff` อ่าน เพิ่ม รับ เบิก นับ แก้ไข และลบหนังสือหรือการ์ดได้ `admin` ลบชั้นวางและชุดการ์ดได้ด้วย ทุกคนใช้คลังร่วมกัน ไม่มีการสมัครสาธารณะหรือคลังแยกตามบัญชี บันทึกชื่อจาก session ลงประวัติ
4. หมุนกุญแจด้วยการเปลี่ยน hash หรือถอนบัญชีโดยนำออกจาก array แล้วรีสตาร์ต backend เพื่อยกเลิกเซสชันของบัญชีที่เปลี่ยนกุญแจหรือถูกถอนสิทธิ์

เซสชันคงอยู่ข้ามการปิดเบราว์เซอร์และรีสตาร์ตเซิร์ฟเวอร์ ตราบใดที่ยังมีคุกกี้และเซสชันไม่หมดอายุ ค่าตั้งต้นให้เข้าสู่ระบบใหม่เมื่อไม่ใช้งาน 7 วัน หรือครบ 30 วันนับจากการล็อกอิน แม้ใช้งานต่อเนื่อง การตรวจเซสชันต่ออายุคุกกี้ได้ภายในเงื่อนไขนี้เท่านั้น เมื่ออัปเกรด SQLite ครั้งแรก ระบบเริ่มนับเวลาสำหรับเซสชันเดิมจากวันอัปเกรด ถ้าใช้เครื่องร่วมกัน ให้ปรับเวลาตามนโยบายของร้านและกด **ออกจากระบบ** ทุกครั้ง ประวัติค้นราคาการ์ดเก็บใน localStorage ของโปรไฟล์เบราว์เซอร์และยังอยู่หลังออกจากระบบ

## Production build และ Deployment

1. ใช้ checkout ที่ตรวจแล้ว รัน `npm ci --prefix frontend` และ `npm run build --prefix frontend` ใน build stage ที่ไม่มี secret ฝั่ง server ติดตั้ง runtime ด้วย `npm ci --omit=dev --prefix backend`
2. จัดวาง `frontend/dist` ข้าง `backend` ตามโครงสร้างเดิม เก็บไฟล์บุคลากรนอกเครื่องเว็บ ทดลองกู้ backup ก่อนเปลี่ยนฐาน ใช้บัญชีเจ้าของเฉพาะตอนทำ migration นำเข้าพนักงานและให้สิทธิ์ตาม [คู่มือฐาน](backend/README.md) เปลี่ยนเป็นบัญชี runtime สิทธิ์จำกัด แล้วรัน `npm run db:audit --prefix backend -- --runtime` หาก exit code ไม่เป็นศูนย์ ให้หยุดก่อนเปิดบริการ
3. ตั้ง `NODE_ENV=production`, `APP_ORIGIN`, `DATABASE_URL` และ CA ตามที่ฐานข้อมูลต้องการ กำหนด `GOOGLE_CLIENT_ID` พร้อมข้อมูลพนักงานในฐานสำหรับ Google Sign-In หรือใช้ `AUTH_USERS` สำหรับโหมดกุญแจ Production ปฏิเสธการเริ่มระบบเมื่อไม่มีทั้งสองวิธี รัน `npm start --prefix backend` ผ่าน process manager ที่ restart เมื่อเกิดข้อผิดพลาด
4. ใช้ HTTPS reverse proxy ที่ origin เดียวกันสำหรับเว็บและ API จำกัดขนาด JSON ที่ 1 MiB ให้สอดคล้องกับ API ตั้งเวลารอให้พอสำหรับ lookup และปิด cache ของ `/api` ไม่มี wildcard CORS หลีกเลี่ยงการบันทึก query string, request body, Cookie, Set-Cookie และ Authorization ในทุกชั้น
5. เริ่มด้วย **หนึ่ง process** เก็บไฟล์ SQLite ของเซสชันบนดิสก์ถาวรนอกโฟลเดอร์เว็บ โดยเฉพาะเมื่อใช้คอนเทนเนอร์ หากต้องการหลาย replica ให้ใช้ shared store สำหรับเซสชัน กุญแจท้าทายของ Google และ rate limit แล้วตรวจ proxy/IP ก่อน
6. ตรวจ `GET /api/health` ต้องได้ 200 และ `{"ok":true}` เมื่อฐานและโครงสร้างสำคัญพร้อม ตรวจหน้า login สิทธิ์สองระดับ การออกจากระบบ และการใช้งานจริงบน staging ก่อนเปิดบริการ เตรียม artifact เวอร์ชันก่อนหน้าไว้สำหรับ rollback

### Deploy บน Vercel (เว็บและ API ในโปรเจกต์เดียว)

`vercel.json` ที่ root build หน้าเว็บจาก `frontend` และรัน Express ทั้งก้อนเป็น Vercel Function (`api/index.mjs`) ที่ region `sin1` ใกล้ Supabase Singapore บน Vercel ระบบเก็บเซสชัน nonce ของ Google Sign-In และ rate limit ของการล็อกอินใน PostgreSQL แทนไฟล์ SQLite (`SESSION_STORE=postgres` เป็นค่าตั้งต้นเมื่อมีตัวแปร `VERCEL`)

1. รัน `backend/migrations/005_shared_sessions.sql` บนฐานหนึ่งครั้ง (Supabase SQL Editor) ถ้าใช้บัญชี runtime แยก ให้สิทธิ์ `SELECT, INSERT, UPDATE, DELETE` บนตาราง `SYS_sessions`, `SYS_login_challenges`, `SYS_rate_limits`
2. ใน Vercel ตั้ง **Root Directory ให้ว่าง** (root ของ repo) ค่า build อ่านจาก `vercel.json`
3. ตั้ง Environment Variables: `NODE_ENV=production`, `APP_ORIGIN` (โดเมน production ของ Vercel), `DATABASE_URL` (Supabase **Session pooler** ไม่ใช่ direct connection), `GOOGLE_CLIENT_ID` หรือ `AUTH_USERS` และ key เสริมเช่น `GEMINI_API_KEY`
4. เพิ่มโดเมน Vercel ใน Authorized JavaScript origins ของ Google OAuth client
5. ตรวจ `https://<โดเมน>/api/health` ต้องได้ `{"ok":true}` Preview deployment จะเรียก API ไม่ได้เพราะ origin ไม่ตรงกับ `APP_ORIGIN`

**การลบหนังสือหรือการ์ดยังคงลบรายการที่เกี่ยวข้องและประวัติตามพฤติกรรมเดิม** ตรวจนโยบายเก็บประวัติและการกู้คืนก่อนให้สิทธิ์ admin
