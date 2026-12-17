-- Card collection details and price assessments recorded when cards are received.
-- Used by routes/cards.js (receive with collection/assessment) and the /api/health check.
ALTER TABLE "DB_comic_inventory"."MD_cards"
  ADD COLUMN IF NOT EXISTS name_th text,
  ADD COLUMN IF NOT EXISTS name_en text,
  ADD COLUMN IF NOT EXISTS name_jp text,
  ADD COLUMN IF NOT EXISTS set_name text,
  ADD COLUMN IF NOT EXISTS card_number text,
  ADD COLUMN IF NOT EXISTS rarity text,
  ADD COLUMN IF NOT EXISTS language text,
  ADD COLUMN IF NOT EXISTS created_at timestamp with time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
  ADD COLUMN IF NOT EXISTS photo_jpeg bytea;

CREATE TABLE IF NOT EXISTS "DB_comic_inventory"."TD_card_price_assessments" (
    id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    receipt_item_id bigint NOT NULL
      REFERENCES "DB_comic_inventory"."TD_stock_receipt_items" (id) ON DELETE CASCADE,
    name_original text NOT NULL,
    price_low numeric(10,2) CHECK (price_low >= 0),
    price_high numeric(10,2) CHECK (price_high >= 0),
    price_source text[] DEFAULT '{}' NOT NULL,
    price_link text[] DEFAULT '{}' NOT NULL,
    suggest_fast numeric(10,2) CHECK (suggest_fast >= 0),
    suggest_mid numeric(10,2) CHECK (suggest_mid >= 0),
    suggest_high numeric(10,2) CHECK (suggest_high >= 0),
    suggest_note text,
    sell_price numeric(10,2) CHECK (sell_price >= 0),
    created_at timestamp with time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    CHECK (price_low IS NULL OR price_high IS NULL OR price_low <= price_high)
);
CREATE INDEX IF NOT EXISTS card_price_assessments_receipt_item_idx
  ON "DB_comic_inventory"."TD_card_price_assessments" (receipt_item_id);
ALTER TABLE "DB_comic_inventory"."TD_card_price_assessments" ENABLE ROW LEVEL SECURITY;
