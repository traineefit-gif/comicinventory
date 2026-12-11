-- TEST DATA ONLY. Fills the blank columns of 001_test_data.sql. Run after 001 (npm run db:seed runs both).
--
-- Sources / confidence
--  * Real series: Japanese titles and author names are the official ones. Thai titles are the commonly used names or
--    transliterations, NOT checked against a Thai publisher's catalogue. Thai author names are transliterations.
--  * Publication year = year of the volume's first release in Japan. Left empty where it is not certain.
--  * Fictional series (Blade of Dawn, Starlight Academy, Ocean Compass, Moonlit Detective, Cafe Kitsune, Sky Pirates)
--    and books with made-up ISBNs are invented; they are marked in books.notes.
BEGIN;

-- ---------- series: Japanese / Thai titles ----------
UPDATE comic_inventory.book_sets bs
   SET title_jp = v.jp, title_th = v.th
  FROM (VALUES
    ('Spy x Family',             'SPY×FAMILY',                   'สปายxแฟมิลี่'),
    ('Chainsaw Man',             'チェンソーマン',                 'เชนซอว์แมน'),
    ('Jujutsu Kaisen',           '呪術廻戦',                      'มหาเวทย์ผนึกมาร'),
    ('Demon Slayer',             '鬼滅の刃',                      'ดาบพิฆาตอสูร'),
    ('One Piece',                'ONE PIECE',                    'วันพีซ'),
    ('Naruto',                   'NARUTO -ナルト-',               'นารูโตะ'),
    ('Death Note',               'DEATH NOTE',                   'เดธโน้ต'),
    ('Kaguya-sama: Love Is War', 'かぐや様は告らせたい',            'คางุยะซามะ สงครามความรัก'),
    ('Blade of Dawn',            '夜明けの刃',                    'ใบมีดแห่งรุ่งอรุณ'),
    ('Moonlit Detective',        '月夜の探偵',                    'นักสืบใต้แสงจันทร์'),
    ('Starlight Academy',        '星光学園',                      'โรงเรียนแสงดาว'),
    ('Ocean Compass',            '海の羅針盤',                    'เข็มทิศมหาสมุทร'),
    ('Cafe Kitsune',             'カフェ・キツネ',                 'คาเฟ่คิทสึเนะ'),
    ('Sky Pirates',              '空賊たち',                      'โจรสลัดฟ้า')
  ) AS v (en, jp, th)
 WHERE bs.title_en = v.en;

-- ---------- books: titles follow the series, plus authors, year, volume count ----------
UPDATE comic_inventory.books b
   SET title_jp = bs.title_jp, title_th = bs.title_th
  FROM comic_inventory.book_sets bs
 WHERE bs.id = b.book_set_id;

UPDATE comic_inventory.books b
   SET author_jp = v.author_jp, author_th = v.author_th, series_volume_count_label = v.vols
  FROM (VALUES
    ('Spy x Family',             '遠藤達哉',   'ทัตสึยะ เอ็นโด',          NULL),
    ('Chainsaw Man',             '藤本タツキ', 'ทัตสึกิ ฟูจิโมโตะ',        NULL),
    ('Jujutsu Kaisen',           '芥見下々',   'เกเกะ อาคุทามิ',           NULL),
    ('Demon Slayer',             '吾峠呼世晴', 'โคโยฮารุ โกโตเงะ',        '23 เล่มจบ'),
    ('One Piece',                '尾田栄一郎', 'เอจิโระ โอดะ',            NULL),
    ('Naruto',                   '岸本斉史',   'มาซาชิ คิชิโมโตะ',        '72 เล่มจบ'),
    ('Death Note',               '大場つぐみ', 'สึกุมิ โอบะ',             '12 เล่มจบ'),
    ('Kaguya-sama: Love Is War', '赤坂アカ',   'อากะ อากาซากะ',          '28 เล่มจบ'),
    -- fictional
    ('Blade of Dawn',            '水城春人',   'ฮารุโตะ มิซึกิ',          '4 เล่มจบ'),
    ('Moonlit Detective',        '藤本葵',     'อาโออิ ฟูจิโมโตะ',        '3 เล่มจบ'),
    ('Starlight Academy',        '田辺美香',   'มิกะ ทานาเบะ',           '6 เล่มจบ'),
    ('Ocean Compass',            '中村空',     'โซระ นากามูระ',          '5 เล่มจบ'),
    ('Cafe Kitsune',             '星野ゆな',   'ยูนะ โฮชิโนะ',           '2 เล่มจบ'),
    ('Sky Pirates',              '天野陸',     'ริคุ อามาโนะ',           '8 เล่ม')
  ) AS v (series, author_jp, author_th, vols)
  JOIN comic_inventory.book_sets bs ON bs.title_en = v.series
 WHERE b.book_set_id = bs.id;

UPDATE comic_inventory.books SET publication_year = v.yr
  FROM (VALUES
    ('9784088820001', 2019), ('9781974709939', 2018), ('9781974710027', 2018), ('9781974710034', 2018),
    ('9781974700523', 2016), ('9781569319017', 1997), ('9781569319000', 1999), ('9781974701391', 2017),
    -- fictional
    ('9780000000011', 2019), ('9780000000012', 2019), ('9780000000041', 2021), ('9780000000042', 2021),
    ('9780000000021', 2020), ('9780000000031', 2018), ('9780000000051', 2022), ('9780000000061', 2023)
  ) AS v (isbn, yr)
 WHERE books.isbn = v.isbn;   -- Death Note vol. 9: year not confirmed, left empty

UPDATE comic_inventory.books
   SET notes = CASE
     WHEN isbn LIKE '978000000%' THEN 'ข้อมูลสมมติสำหรับทดสอบ (เรื่องและ ISBN ไม่มีจริง)'
     WHEN isbn = '9784088820001'  THEN 'ISBN สมมติสำหรับทดสอบ'
     ELSE 'ปีพิมพ์ = ปีที่ออกเล่มนี้ครั้งแรกในญี่ปุ่น ชื่อไทยเป็นชื่อที่ใช้กันทั่วไป ยังไม่ตรวจกับสำนักพิมพ์ไทย'
   END;

-- ---------- cards without a cover ----------
UPDATE comic_inventory.cards
   SET cover_url = 'https://api.scryfall.com/cards/named?exact=' || replace(title, ' ', '%20') || '&format=image&version=normal'
 WHERE cover_url IS NULL AND subtitle LIKE 'Magic%';

-- ---------- card sell prices (test values) ----------
UPDATE comic_inventory.cards SET price_thb = 30 + (id * 37 % 20) * 10 WHERE price_thb IS NULL;

-- ---------- sets for sale ----------
UPDATE comic_inventory.book_set_listings
   SET notes = 'สินค้าใหม่ ครบชุดตามช่วงเล่มที่ระบุ (ข้อมูลทดสอบ)'
 WHERE notes IS NULL;
-- listing_url is left empty on purpose: a real Shopee link cannot be made up

COMMIT;
