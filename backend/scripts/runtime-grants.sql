-- Least-privilege database role for the web app (Vercel). Run as the schema owner, e.g. in the Supabase SQL Editor.
-- Safe to run again: it only adds what is missing. Migrations, staff import and the staff-admin dev tool keep the owner account.
--
-- After running it:
--   1. set a password (never commit it):  ALTER ROLE inventory_runtime WITH LOGIN PASSWORD '<long random password>';
--   2. on Vercel set DATABASE_URL to the pooler URL with the user  inventory_runtime.<project-ref>  and that password
--   3. check from a machine with that URL:  npm run db:audit --prefix backend -- --runtime   (must print "Runtime checks passed")
--
-- What the app may do, table by table (from backend/src): nothing outside these grants, no DDL, no staff_private
-- tables except the login columns of MD_Staff. Every table has RLS on, so each grant comes with a policy for this role only.
BEGIN;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'inventory_runtime') THEN
    -- the defaults are already no superuser, no createdb / createrole, no replication, no bypassrls
    CREATE ROLE inventory_runtime NOLOGIN NOINHERIT;
  END IF;
END $$;
ALTER ROLE inventory_runtime SET search_path = "DB_comic_inventory";
ALTER ROLE inventory_runtime SET statement_timeout = '30s';

GRANT USAGE ON SCHEMA "DB_comic_inventory" TO inventory_runtime;
SET LOCAL search_path = "DB_comic_inventory";

-- read only
GRANT SELECT ON "SD_locations_status", "SD_books_stock", "SD_cards_stock", "TD_sales_records" TO inventory_runtime;
-- full row maintenance
GRANT SELECT, INSERT, UPDATE, DELETE ON
  "MD_books", "MD_cards", "MD_card_sets", "MD_locations", "TD_book_inventory",
  "SYS_sessions", "SYS_login_challenges", "SYS_rate_limits" TO inventory_runtime;
-- history: written and removed with the item it belongs to, never edited
GRANT SELECT, INSERT, DELETE ON "TD_stock_movements", "TD_stock_receipt_items", "TD_price_history" TO inventory_runtime;
-- append only
GRANT SELECT, INSERT ON "MD_book_sets", "TD_stock_receipts", "TD_card_price_assessments", "TD_deletion_log", "TD_shopee_emails" TO inventory_runtime;
GRANT UPDATE (restored_by, restored_at) ON "TD_deletion_log" TO inventory_runtime; -- restore marks the line
-- Shopee orders are upserted (INSERT ... ON CONFLICT DO UPDATE needs UPDATE)
GRANT SELECT, INSERT, UPDATE ON "TD_shopee_orders" TO inventory_runtime;
-- shop settings are upserted by admins (PUT /api/books/price-formula)
GRANT SELECT, INSERT, UPDATE ON "SYS_settings" TO inventory_runtime;

-- one permissive policy per RLS table, for this role only (other roles such as anon stay locked out)
DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['MD_books', 'MD_book_sets', 'MD_cards', 'MD_card_sets', 'MD_locations', 'TD_book_inventory',
    'TD_stock_movements', 'TD_stock_receipts', 'TD_stock_receipt_items', 'TD_price_history', 'TD_card_price_assessments',
    'TD_deletion_log', 'TD_shopee_orders', 'TD_shopee_emails', 'SYS_sessions', 'SYS_login_challenges', 'SYS_rate_limits', 'SYS_settings', 'TD_sales_records']
  LOOP
    EXECUTE format('DROP POLICY IF EXISTS inventory_runtime_all ON "DB_comic_inventory".%I', t);
    EXECUTE format('CREATE POLICY inventory_runtime_all ON "DB_comic_inventory".%I FOR ALL TO inventory_runtime USING (true) WITH CHECK (true)', t);
  END LOOP;
END $$;

-- staff login: read the login columns of MD_Staff only (no salary, bank or address tables)
GRANT USAGE ON SCHEMA staff_private TO inventory_runtime;
GRANT SELECT ("ID_Staff", "Email", "Status", "Authority", "FullNameTH", "FullNameEN", "FullNameJP", "NickName", "JobTitle")
  ON staff_private."MD_Staff" TO inventory_runtime;
DROP POLICY IF EXISTS staff_login_read ON staff_private."MD_Staff";
CREATE POLICY staff_login_read ON staff_private."MD_Staff" FOR SELECT TO inventory_runtime USING (true);

COMMIT;
