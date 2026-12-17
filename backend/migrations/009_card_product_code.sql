-- Code printed on a sealed box / pack, e.g. "MEGA M7" (Aura Seeker booster pack).
-- Used by routes/cards.js (receive) and lib/inventory-queries.js.
ALTER TABLE "DB_comic_inventory"."MD_cards"
  ADD COLUMN IF NOT EXISTS product_code text;
