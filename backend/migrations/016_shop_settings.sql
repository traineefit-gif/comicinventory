-- Shop-wide settings shared by every device, one row per key (for now: book_price_formula, the suggested price
-- on the pricing page = Japanese cover price x rate, rounded up to step baht). Only admins change them.
CREATE TABLE IF NOT EXISTS "DB_comic_inventory"."SYS_settings" (
    key text PRIMARY KEY,
    value jsonb NOT NULL,
    updated_by text,
    updated_at timestamp with time zone DEFAULT CURRENT_TIMESTAMP NOT NULL
);
ALTER TABLE "DB_comic_inventory"."SYS_settings" ENABLE ROW LEVEL SECURITY;
