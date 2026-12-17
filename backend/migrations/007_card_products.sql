-- Sealed card products and single-card details.
--   product_type  single = one card, box = booster box, pack = booster pack
--   ean13         barcode printed on a box / pack (unique when set)
--   units_per     packs in a box, or cards in a pack
--   finish        normal / foil (single cards)
--   card_condition NM / LP / MP / HP (single cards); the same card in another condition is a separate stock row
-- Used by routes/cards.js (receive, lookup by EAN) and lib/inventory-queries.js.
ALTER TABLE "DB_comic_inventory"."MD_cards"
  ADD COLUMN IF NOT EXISTS product_type text DEFAULT 'single' NOT NULL,
  ADD COLUMN IF NOT EXISTS ean13 text,
  ADD COLUMN IF NOT EXISTS units_per integer,
  ADD COLUMN IF NOT EXISTS finish text,
  ADD COLUMN IF NOT EXISTS card_condition text;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'cards_product_type_check') THEN
    ALTER TABLE "DB_comic_inventory"."MD_cards"
      ADD CONSTRAINT cards_product_type_check CHECK (product_type IN ('single', 'box', 'pack')),
      ADD CONSTRAINT cards_ean13_check CHECK (ean13 IS NULL OR ean13 ~ '^[0-9]{13}$'),
      ADD CONSTRAINT cards_units_per_check CHECK (units_per IS NULL OR units_per BETWEEN 1 AND 10000),
      ADD CONSTRAINT cards_finish_check CHECK (finish IS NULL OR finish IN ('normal', 'foil')),
      ADD CONSTRAINT cards_condition_check CHECK (card_condition IS NULL OR card_condition IN ('NM', 'LP', 'MP', 'HP'));
  END IF;
END $$;

CREATE UNIQUE INDEX IF NOT EXISTS md_cards_ean13_key ON "DB_comic_inventory"."MD_cards" (ean13) WHERE ean13 IS NOT NULL;
