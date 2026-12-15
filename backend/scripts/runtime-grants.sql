-- Run manually as schema owner with psql -v runtime_role=... on a reviewed target.
-- Use a separate LOGIN role without elevated privileges or inherited owner roles.
BEGIN;
GRANT USAGE ON SCHEMA "DB_comic_inventory" TO :"runtime_role";
SET LOCAL search_path = "DB_comic_inventory";
GRANT SELECT ON "SD_locations_status", "MD_book_set_listing_books", "MD_book_set_listings",
  "MD_book_sets", "MD_books", "MD_cards", "MD_locations", "TD_book_inventory",
  "TD_price_history", "TD_stock_movements", "TD_stock_receipt_items", "TD_stock_receipts" TO :"runtime_role";
GRANT INSERT, UPDATE, DELETE ON "MD_books", "MD_cards", "MD_locations", "TD_book_inventory" TO :"runtime_role";
GRANT INSERT, DELETE ON "MD_book_set_listings", "TD_price_history", "TD_stock_movements", "TD_stock_receipt_items" TO :"runtime_role";
GRANT DELETE ON "MD_book_set_listing_books" TO :"runtime_role";
GRANT INSERT ON "MD_book_sets", "TD_stock_receipts" TO :"runtime_role";
GRANT SELECT, INSERT ON "TD_card_price_assessments" TO :"runtime_role";
GRANT USAGE ON SCHEMA staff_private TO :"runtime_role";
GRANT SELECT ("ID_Staff", "Email", "Status", "Authority", "FullNameTH", "FullNameEN", "FullNameJP", "NickName", "JobTitle")
  ON staff_private."MD_Staff" TO :"runtime_role";
DROP POLICY IF EXISTS staff_login_read ON staff_private."MD_Staff";
CREATE POLICY staff_login_read ON staff_private."MD_Staff" FOR SELECT TO :"runtime_role" USING (true);
COMMIT;
