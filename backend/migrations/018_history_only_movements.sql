-- Past sales written down after the fact (scripts/import-history.js): an issue that never changed any stock count.
-- history_only rows show in the movement history and the sales report; the stock cut and its return ignore them.
ALTER TABLE "DB_comic_inventory"."TD_stock_movements"
  ADD COLUMN IF NOT EXISTS history_only boolean DEFAULT false NOT NULL;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'stock_movements_history_only_check'
                 AND conrelid = '"DB_comic_inventory"."TD_stock_movements"'::regclass) THEN
    ALTER TABLE "DB_comic_inventory"."TD_stock_movements" ADD CONSTRAINT stock_movements_history_only_check CHECK (
      NOT history_only OR (activity = 'issue' AND note IS NOT NULL AND unit_price IS NOT NULL
        AND from_location_id IS NULL AND to_location_id IS NULL AND receipt_id IS NULL));
  END IF;
END $$;

-- the same sale is never written down twice
CREATE UNIQUE INDEX IF NOT EXISTS td_stock_movements_history_unique
  ON "DB_comic_inventory"."TD_stock_movements" (note, book_id, unit_price) WHERE history_only;
