-- Sales channel for an issue (Shopee / Facebook). Matches the live Supabase schema.
ALTER TABLE "DB_comic_inventory"."TD_stock_movements"
  ADD COLUMN IF NOT EXISTS issue_channel text;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'stock_movements_issue_channel_check'
      AND conrelid = '"DB_comic_inventory"."TD_stock_movements"'::regclass
  ) THEN
    ALTER TABLE "DB_comic_inventory"."TD_stock_movements"
      ADD CONSTRAINT stock_movements_issue_channel_check CHECK (
        issue_channel IS NULL OR (activity = 'issue' AND issue_channel = ANY (ARRAY['shopee', 'facebook']))
      );
  END IF;
END $$;
