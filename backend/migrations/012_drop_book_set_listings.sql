-- Book set listings belonged to the removed "Book Sets" page (sets sold as one listing). Nothing uses them any more.
-- Drops the two listing tables, their stock view, and the listing column of stock movements.
-- Series (MD_book_sets) and books stay. Stops instead of deleting anything if a listing or a movement of one still exists.
DO $$
BEGIN
  -- nested so the row check is only planned while the table still exists (the migration runs on every db:migrate)
  IF to_regclass('"DB_comic_inventory"."MD_book_set_listings"') IS NOT NULL THEN
    IF EXISTS (SELECT 1 FROM "DB_comic_inventory"."MD_book_set_listings") THEN
      RAISE EXCEPTION 'MD_book_set_listings still has rows: export or delete them first';
    END IF;
  END IF;
  IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'DB_comic_inventory'
               AND table_name = 'TD_stock_movements' AND column_name = 'book_set_listing_id') THEN
    IF EXISTS (SELECT 1 FROM "DB_comic_inventory"."TD_stock_movements" WHERE book_set_listing_id IS NOT NULL) THEN
      RAISE EXCEPTION 'stock movements still point at book set listings';
    END IF;
    ALTER TABLE "DB_comic_inventory"."TD_stock_movements" DROP CONSTRAINT IF EXISTS stock_movements_book_set_listing_id_fkey;
    -- same rule as before, without the listing column: a movement names one book or one card (a shelve may name none)
    ALTER TABLE "DB_comic_inventory"."TD_stock_movements" DROP CONSTRAINT IF EXISTS stock_movements_one_item;
    ALTER TABLE "DB_comic_inventory"."TD_stock_movements" DROP COLUMN book_set_listing_id;
    ALTER TABLE "DB_comic_inventory"."TD_stock_movements" ADD CONSTRAINT stock_movements_one_item CHECK (
      (activity = 'shelve' AND num_nonnulls(book_id, card_id) <= 1) OR (activity <> 'shelve' AND num_nonnulls(book_id, card_id) = 1));
  END IF;
END $$;

DROP VIEW IF EXISTS "DB_comic_inventory"."SD_sets_stock";
DROP TABLE IF EXISTS "DB_comic_inventory"."MD_book_set_listing_books";
DROP TABLE IF EXISTS "DB_comic_inventory"."MD_book_set_listings";
