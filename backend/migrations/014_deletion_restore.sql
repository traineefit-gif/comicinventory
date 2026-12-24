-- A deleted book or card can be put back from its deletion log line (POST /api/deletions/:id/restore).
-- These record who restored it and when; a restored line cannot be restored twice.
ALTER TABLE "DB_comic_inventory"."TD_deletion_log" ADD COLUMN IF NOT EXISTS restored_by text;
ALTER TABLE "DB_comic_inventory"."TD_deletion_log" ADD COLUMN IF NOT EXISTS restored_at timestamp with time zone;
