-- Indexes for the foreign keys that had none, so deleting a shelf, a receipt, a book or a card
-- (and the restore / archive lookups by book_id / card_id) do not scan the whole history table.
CREATE INDEX IF NOT EXISTS td_stock_movements_from_location_idx ON "DB_comic_inventory"."TD_stock_movements" (from_location_id) WHERE from_location_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS td_stock_movements_to_location_idx ON "DB_comic_inventory"."TD_stock_movements" (to_location_id) WHERE to_location_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS td_stock_movements_receipt_idx ON "DB_comic_inventory"."TD_stock_movements" (receipt_id) WHERE receipt_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS td_stock_receipt_items_book_idx ON "DB_comic_inventory"."TD_stock_receipt_items" (book_id) WHERE book_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS td_stock_receipt_items_card_idx ON "DB_comic_inventory"."TD_stock_receipt_items" (card_id) WHERE card_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS td_stock_receipt_items_location_idx ON "DB_comic_inventory"."TD_stock_receipt_items" (location_id) WHERE location_id IS NOT NULL;
