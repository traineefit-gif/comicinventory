-- TEST DATA ONLY. Invented quantities and fake ISBNs (except where noted); same content as frontend/js/mock.js.
-- Run after migrations 001 and 002. Safe to re-run: it clears the tables first.
BEGIN;

TRUNCATE comic_inventory.stock_movements, comic_inventory.price_history,
         comic_inventory.stock_receipt_items, comic_inventory.stock_receipts,
         comic_inventory.book_set_listing_books, comic_inventory.book_set_listings,
         comic_inventory.cards, comic_inventory.book_inventory,
         comic_inventory.books, comic_inventory.book_sets, comic_inventory.locations
         RESTART IDENTITY CASCADE;

-- ---------- locations ----------
INSERT INTO comic_inventory.locations (code, zone, status, floor) VALUES
 -- manga: B-<floor><shelf no>, card games: C-<floor><shelf no>; every test shelf is on floor 1
 ('B-101','มังงะ','active',1), ('B-102','มังงะ','active',1), ('B-103','มังงะ','active',1), ('B-104','มังงะ','active',1),
 ('B-105','มังงะ','active',1), ('B-106','มังงะ','active',1), ('B-107','มังงะ','active',1),
 ('C-101','การ์ดเกม','inactive',1), ('C-102','การ์ดเกม','active',1),  -- C-102 has no stock -> shows as "empty"
 ('C-103','การ์ดเกม','active',1), ('C-104','การ์ดเกม','active',1), ('C-105','การ์ดเกม','active',1);

-- ---------- series ----------
INSERT INTO comic_inventory.book_sets (title_en) VALUES
 ('Spy x Family'), ('Chainsaw Man'), ('Jujutsu Kaisen'), ('Demon Slayer'), ('One Piece'),
 ('Naruto'), ('Death Note'), ('Kaguya-sama: Love Is War'), ('Blade of Dawn'),
 ('Moonlit Detective'), ('Starlight Academy'), ('Ocean Compass'), ('Cafe Kitsune'), ('Sky Pirates');

-- ---------- books + stock (one shelf each) ----------
-- Real ISBNs for the first group (from the mock's cover URLs); the rest are made up.
WITH src (isbn, series, vol, author, cats, price, qty, loc) AS (VALUES
 ('9784088820001','Spy x Family','1','Tatsuya Endo',            ARRAY['Action','Comedy'],          160, 8,  'B-101'),
 ('9781974709939','Chainsaw Man','1','Tatsuki Fujimoto',        ARRAY['Action','Horror'],          160, 12, 'B-101'),
 ('9781974710027','Jujutsu Kaisen','1','Gege Akutami',          ARRAY['Action','Supernatural'],    150, 5,  'B-102'),
 ('9781974710034','Jujutsu Kaisen','2','Gege Akutami',          ARRAY['Action','Supernatural'],    150, 0,  'B-102'),
 ('9781974700523','Demon Slayer','1','Koyoharu Gotouge',        ARRAY['Action','Fantasy'],         170, 15, 'B-102'),
 ('9781569319017','One Piece','1','Eiichiro Oda',               ARRAY['Action','Adventure'],       180, 0,  'B-105'),
 ('9781569319000','Naruto','1','Masashi Kishimoto',             ARRAY['Action','Adventure'],       140, 9,  'B-105'),
 ('9781421506302','Death Note','9','Tsugumi Ohba',              ARRAY['Mystery','Thriller'],       190, 3,  'B-106'),
 ('9781974701391','Kaguya-sama: Love Is War','7','Aka Akasaka', ARRAY['Comedy','Romance'],         150, 14, 'B-106'),
 ('9780000000011','Blade of Dawn','1','Haruto Mizuki',          ARRAY['Action','Fantasy'],         130, 11, 'B-103'),
 ('9780000000012','Blade of Dawn','2','Haruto Mizuki',          ARRAY['Action','Fantasy'],         130, 6,  'B-103'),
 ('9780000000021','Starlight Academy','1','Mika Tanabe',        ARRAY['Comedy','School'],          120, 4,  'B-103'),
 ('9780000000031','Ocean Compass','1','Sora Nakamura',          ARRAY['Adventure'],                120, 0,  'B-104'),
 ('9780000000041','Moonlit Detective','1','Aoi Fujimoto',       ARRAY['Mystery','Supernatural'],   140, 7,  'B-104'),
 ('9780000000042','Moonlit Detective','2','Aoi Fujimoto',       ARRAY['Mystery','Supernatural'],   140, 5,  'B-104'),
 ('9780000000051','Cafe Kitsune','1','Yuna Hoshino',            ARRAY['Comedy','Slice of Life'],   110, 2,  'B-107'),
 ('9780000000061','Sky Pirates','1','Riku Amano',               ARRAY['Adventure','Fantasy'],      130, 18, 'B-107')
), ins AS (
  INSERT INTO comic_inventory.books (book_set_id, isbn, title_en, author_en, publisher, volume_label, categories, price_thb)
  SELECT bs.id, s.isbn, s.series, s.author, 'Shueisha', s.vol, s.cats, s.price
  FROM src s JOIN comic_inventory.book_sets bs ON bs.title_en = s.series
  RETURNING id, isbn
)
INSERT INTO comic_inventory.book_inventory (book_id, location_id, quantity_on_hand)
SELECT ins.id, l.id, s.qty
FROM ins JOIN src s ON s.isbn = ins.isbn JOIN comic_inventory.locations l ON l.code = s.loc;

-- covers for the real ISBNs; the frontend draws a generated cover when an image is missing or fails to load
UPDATE comic_inventory.books
   SET cover_url = 'https://covers.openlibrary.org/b/isbn/' || isbn || '-L.jpg?default=false'
 WHERE isbn IN ('9781974709939','9781974710027','9781974710034','9781974700523','9781569319017','9781569319000','9781421506302','9781974701391');

-- ---------- sets for sale (listings) ----------
INSERT INTO comic_inventory.book_set_listings (book_set_id, channel, sku, title, volume_range_label, condition_label, price_thb, quantity_on_hand)
SELECT bs.id, 'shopee', x.sku, x.title, x.rng, 'new', x.price, x.qty
FROM (VALUES
 ('Spy x Family','000001','Spy x Family เซ็ตพิเศษ','เล่ม 1-3 + โปสเตอร์',520,5),
 ('Chainsaw Man','000002','Chainsaw Man เซ็ตครบชุด','เล่ม 1-11',1650,3),
 ('Jujutsu Kaisen','000003','Jujutsu Kaisen เซ็ตพิเศษ','เล่ม 1-6',890,1),
 ('Demon Slayer','000004','Demon Slayer เซ็ตครบชุด','เล่ม 1-23',3600,7),
 ('One Piece','000005','One Piece เซ็ตพิเศษ','เล่ม 1-10',1700,0),
 ('Naruto','000006','Naruto เซ็ตเริ่มต้น','เล่ม 1-5',650,12),
 ('Death Note','000007','Death Note เซ็ตครบชุด','เล่ม 1-12',2100,9),
 ('Kaguya-sama: Love Is War','000008','Kaguya-sama เซ็ตพิเศษ','เล่ม 1-7',1000,14),
 ('Blade of Dawn','000009','Blade of Dawn เซ็ตครบชุด','เล่ม 1-4',480,6),
 ('Moonlit Detective','000010','Moonlit Detective เซ็ตเริ่มต้น','เล่ม 1-3',400,4)
) AS x (series, sku, title, rng, price, qty)
JOIN comic_inventory.book_sets bs ON bs.title_en = x.series;

-- a listing contains the books we have of that series
INSERT INTO comic_inventory.book_set_listing_books (listing_id, book_id, book_set_id)
SELECT li.id, b.id, li.book_set_id
FROM comic_inventory.book_set_listings li
JOIN comic_inventory.books b ON b.book_set_id = li.book_set_id;

-- ---------- cards ----------
INSERT INTO comic_inventory.cards (title, subtitle, categories, cover_url, location_id, quantity_on_hand)
SELECT x.title, x.subtitle, ARRAY[x.cat], x.cover, l.id, x.qty
FROM (VALUES
 ('Pikachu','Pokémon TCG · Base Set','Pokémon','https://images.pokemontcg.io/base1/58.png',24,'C-105'),
 ('Charizard','Pokémon TCG · Base Set','Pokémon','https://images.pokemontcg.io/base1/4.png',2,'C-105'),
 ('Blastoise','Pokémon TCG · Base Set','Pokémon','https://images.pokemontcg.io/base1/2.png',6,'C-105'),
 ('Venusaur','Pokémon TCG · Base Set','Pokémon','https://images.pokemontcg.io/base1/15.png',0,'C-105'),
 ('Mewtwo','Pokémon TCG · Base Set','Pokémon','https://images.pokemontcg.io/base1/10.png',9,'C-105'),
 ('Dark Magician','Yu-Gi-Oh! · Single card','Yu-Gi-Oh!','https://images.ygoprodeck.com/images/cards/46986414.jpg',18,'C-105'),
 ('Blue-Eyes White Dragon','Yu-Gi-Oh! · Single card','Yu-Gi-Oh!','https://images.ygoprodeck.com/images/cards/89631139.jpg',4,'C-105'),
 ('Red-Eyes Black Dragon','Yu-Gi-Oh! · Single card','Yu-Gi-Oh!','https://images.ygoprodeck.com/images/cards/74677422.jpg',12,'C-105'),
 ('Exodia the Forbidden One','Yu-Gi-Oh! · Single card','Yu-Gi-Oh!','https://images.ygoprodeck.com/images/cards/33396948.jpg',0,'C-105'),
 ('Lightning Bolt','Magic: The Gathering','Magic',NULL,20,'C-105'),
 ('Counterspell','Magic: The Gathering','Magic',NULL,15,'C-105'),
 ('Llanowar Elves','Magic: The Gathering','Magic',NULL,5,'C-105'),
 ('Serra Angel','Magic: The Gathering','Magic',NULL,8,'C-105'),
 ('Black Lotus','Magic: The Gathering','Magic',NULL,1,'C-103')
) AS x (title, subtitle, cat, cover, qty, loc)
JOIN comic_inventory.locations l ON l.code = x.loc;

-- ---------- receipts + price history ----------
INSERT INTO comic_inventory.stock_receipts (receipt_no, received_at, operator) VALUES
 ('RC20261201-001', now() - interval '9 days', 'Alex K.'),
 ('RC20261206-001', now() - interval '4 days', 'Beam');

INSERT INTO comic_inventory.stock_receipt_items (receipt_id, book_id, location_id, quantity, cost_price)
SELECT r.id, b.id, l.id, x.qty, x.cost
FROM (VALUES
 ('RC20261201-001','9781974709939',12,95,'B-101'),
 ('RC20261201-001','9781974700523',15,100,'B-102'),
 ('RC20261206-001','9781569319000',9,80,'B-105')
) AS x (receipt_no, isbn, qty, cost, loc)
JOIN comic_inventory.stock_receipts r ON r.receipt_no = x.receipt_no
JOIN comic_inventory.books b ON b.isbn = x.isbn
JOIN comic_inventory.locations l ON l.code = x.loc;

INSERT INTO comic_inventory.price_history (book_id, old_price, new_price, changed_at)
SELECT b.id, x.old_p, x.new_p, now() - x.ago * interval '1 day'
FROM (VALUES ('9781974709939',150,160,9), ('9781569319000',130,140,4)) AS x (isbn, old_p, new_p, ago)
JOIN comic_inventory.books b ON b.isbn = x.isbn;

-- ---------- movements (spread over ~2 weeks) ----------
-- exactly one of isbn / card / set_sku is filled, except 'shelve' rows which only use to_loc
INSERT INTO comic_inventory.stock_movements
    (activity, book_id, card_id, book_set_listing_id, quantity, from_location_id, to_location_id, receipt_id, note, operator, occurred_at)
SELECT x.activity, b.id, c.id, li.id, x.qty, lf.id, lt.id, r.id, x.note, x.op, now() - x.ago * interval '1 hour'
FROM (VALUES
 ('receive','9781974709939',NULL,NULL, 12,NULL,'B-101','RC20261201-001','เพิ่มเข้าคลังจากการสั่งซื้อ','Alex K.',216),
 ('receive','9781974700523',NULL,NULL, 15,NULL,'B-102','RC20261201-001','เพิ่มเข้าคลังจากการสั่งซื้อ','Alex K.',215),
 ('receive','9781569319000',NULL,NULL,  9,NULL,'B-105','RC20261206-001','รับจากผู้จัดจำหน่าย','Beam',96),
 ('issue',  '9781974709939',NULL,NULL, -2,'B-101',NULL,NULL,'จำหน่ายออนไลน์','Cherry',150),
 ('issue',  '9781569319017',NULL,NULL, -3,'B-105',NULL,NULL,'จำหน่ายหน้าร้าน','Beam',120),
 ('issue',  '9781974710034',NULL,NULL, -1,'B-102',NULL,NULL,'จำหน่ายออนไลน์','Cherry',70),
 ('issue',  '9781974701391',NULL,NULL, -2,'B-106',NULL,NULL,'จำหน่ายหน้าร้าน','Alex K.',50),
 ('receive',NULL,'Pikachu',NULL,       24,NULL,'C-105',NULL,'รับจากผู้จัดจำหน่าย','Beam',200),
 ('receive',NULL,'Dark Magician',NULL, 18,NULL,'C-105',NULL,'เพิ่มเข้าคลังจากการสั่งซื้อ','Alex K.',190),
 ('issue',  NULL,'Charizard',NULL,     -1,'C-105',NULL,NULL,'จำหน่ายออนไลน์','Cherry',100),
 ('issue',  NULL,'Venusaur',NULL,      -2,'C-105',NULL,NULL,'จำหน่ายหน้าร้าน','Cherry',60),
 ('issue',  NULL,'Black Lotus',NULL,   -1,'C-103',NULL,NULL,'จำหน่ายออนไลน์','Alex K.',30),
 ('set',    NULL,NULL,'000001',         1,NULL,NULL,NULL,'จัดชุดเซ็ตหนังสือ','Beam',140),
 ('set',    NULL,NULL,'000006',         2,NULL,NULL,NULL,'จัดชุดเซ็ตหนังสือ','Alex K.',80),
 ('shelve', NULL,NULL,NULL,          NULL,NULL,'B-101',NULL,'จัดเรียงตามหมวดหมู่','Cherry',170),
 ('shelve', NULL,NULL,NULL,          NULL,NULL,'C-105',NULL,'จัดเรียงตามหมวดหมู่','Beam',40)
) AS x (activity, isbn, card_title, set_sku, qty, from_loc, to_loc, receipt_no, note, op, ago)
LEFT JOIN comic_inventory.books b ON b.isbn = x.isbn
LEFT JOIN comic_inventory.cards c ON c.title = x.card_title
LEFT JOIN comic_inventory.book_set_listings li ON li.sku = x.set_sku
LEFT JOIN comic_inventory.locations lf ON lf.code = x.from_loc
LEFT JOIN comic_inventory.locations lt ON lt.code = x.to_loc
LEFT JOIN comic_inventory.stock_receipts r ON r.receipt_no = x.receipt_no;

COMMIT;
