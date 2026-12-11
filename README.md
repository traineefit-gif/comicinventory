# Comic Inventory

ระบบสต็อกหนังสือการ์ตูนและการ์ดเกม

| ส่วน | เทคโนโลยี | โฟลเดอร์ |
|---|---|---|
| หน้าเว็บ | Vue 3 + Vue Router + Vite + Tailwind CSS v4 | [frontend/](frontend/) |
| API | Node.js (ต้อง 20.6 ขึ้นไป) + Express 5 + `pg` | [backend/](backend/) |
| ฐานข้อมูล | PostgreSQL 15 ขึ้นไป (schema `comic_inventory`) | [backend/migrations/](backend/migrations/), [backend/seeds/](backend/seeds/) |

## เริ่มใช้งาน (dev)

ต้องมี PostgreSQL และฐานข้อมูลเปล่าที่สร้างไว้แล้ว เช่น `comic_inventory_dev`

```powershell
# 1) backend
cd backend
npm install
copy .env.example .env          # แก้ DATABASE_URL ให้ตรงกับเครื่อง
npm run db:reset                # สร้างตาราง + ใส่ข้อมูลทดสอบ (ลบ schema comic_inventory ก่อน!)
npm run dev                     # http://localhost:3000

# 2) frontend (เทอร์มินัลอีกอัน)
cd frontend
npm install
npm run dev                     # http://localhost:5173  (proxy /api ไปที่ backend)
```

- `npm run db:migrate` รัน migration ที่ยังไม่เคยรัน (ไม่ลบข้อมูล) ส่วน `npm run db:seed` ใส่ข้อมูลทดสอบโดยล้างตารางก่อน
- อยากดูหน้าเว็บโดยไม่ต่อ backend: ตั้ง `VITE_USE_MOCK=true` ใน `frontend/.env` จะใช้ข้อมูลสมมติจาก `src/api/mock.js`
- ขึ้นใช้งานจริง: `npm run build` ใน `frontend` แล้วรัน backend ตัวเดียว Express จะเสิร์ฟโฟลเดอร์ `frontend/dist` ให้เอง

## โครงสร้าง

```
backend/
  migrations/        001 โครงสร้างหลัก, 002 ตารางที่หน้าเว็บต้องใช้ (การ์ด ใบรับเข้า ประวัติเคลื่อนไหว ฯลฯ)
  seeds/             ข้อมูลทดสอบ
  scripts/db.js      migrate / seed / reset
  src/
    server.js        สร้างแอป Express และผูก route
    config.js        ค่าจาก environment (PORT, LOW_STOCK_MAX, DEFAULT_OPERATOR, BOOK_API)
    db.js            pg Pool + transaction helper
    lib/http.js      HttpError, errorHandler, paging, toId, likeOf
    lib/stock.js     สถานะสต็อก และ query รายการแบบแบ่งหน้าที่ใช้ร่วมกัน
    routes/          books, cards, sets (book-sets), locations, movements, dashboard
frontend/            ใช้ import แบบ alias  @/ = src/
  src/
    main.js, App.vue จุดเริ่มต้น
    router/          เส้นทาง (hash history)
    layouts/         MainLayout (แถบข้าง/หัวหน้า) และ NavMenu
    views/           หน้าจอ: Dashboard, Collection (หนังสือ/การ์ด), Sets, Locations, Movements, Reports, Receive, Issue, CardReceive, CardIssue
    components/      ส่วนประกอบที่ใช้ซ้ำ (Modal, StatCard, SortSelect, ...) และ items/ (ItemCard, SetCollage ฯลฯ)
    composables/     useLoader, useListPage
    stores/          state ที่ใช้ร่วมกัน: search (ช่องค้นหา), theme
    i18n/            พจนานุกรม th / en / ja และ t()
    api/             index.js (เรียก API จริงหรือ mock), mock.js (ข้อมูลสมมติ)
    utils/           format, icons, art (ปกที่สร้างเอง), locationStatus, ui
    assets/          styles.css (Tailwind + ธีม)
  public/img/        ภาพ hero
  API.md             สัญญาของ API ที่หน้าเว็บเรียก
```

## ข้อควรรู้

- **ยังไม่มีระบบล็อกอิน:** ชื่อผู้ดำเนินการในประวัติใช้ค่า `DEFAULT_OPERATOR` ใน `backend/.env`
- **ลบหนังสือ:** ลบประวัติเคลื่อนไหว ใบรับเข้า และสต็อกของเล่มนั้นไปด้วย (ผู้ใช้ต้องกดยืนยันก่อน)
- **หน้ารับเข้าคลัง:** ISBN ที่ไม่มีในระบบจะถูกค้นจาก Open Library (ส่งไปเฉพาะเลข ISBN) ตั้ง `BOOK_API=off` เพื่อปิด ส่วนการแปลชื่อด้วย AI ยังไม่ได้ต่อ ผู้ใช้กรอกชื่อภาษาอื่นเอง
- **เมนูเบิกออก / จัดชั้นวาง** ยังเป็นหน้า "กำลังพัฒนา"
