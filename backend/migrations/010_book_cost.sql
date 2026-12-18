-- A book's cost price (THB per copy), editable on the book page.
-- Starts from the book's latest receipt; every new receipt updates it. Receipt lines keep their own cost.
-- Used by routes/books.js (receive, edit) and lib/inventory-queries.js.
ALTER TABLE "DB_comic_inventory"."MD_books"
  ADD COLUMN IF NOT EXISTS cost_thb numeric(12,2);

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'books_cost_thb_check') THEN
    ALTER TABLE "DB_comic_inventory"."MD_books"
      ADD CONSTRAINT books_cost_thb_check CHECK (cost_thb IS NULL OR cost_thb >= 0);
  END IF;
END $$;

UPDATE "DB_comic_inventory"."MD_books" b SET cost_thb = latest.cost_price
  FROM (SELECT DISTINCT ON (i.book_id) i.book_id, i.cost_price
          FROM "DB_comic_inventory"."TD_stock_receipt_items" i
         WHERE i.book_id IS NOT NULL
         ORDER BY i.book_id, i.receipt_id DESC, i.id DESC) latest
 WHERE b.id = latest.book_id AND b.cost_thb IS NULL;
