-- More of a single card's printed identity, e.g. ジバコイルex · SV1V · 028/078 · RR · HP 330 · Illustrator hncl.
--   set_code     printed set code (SV1V, OP-09, M7); set_name keeps the set's name (Violet ex)
--   hp           printed HP (Pokémon)
--   illustrator  printed illustrator credit
-- Used by routes/cards.js (receive) and lib/inventory-queries.js.
ALTER TABLE "DB_comic_inventory"."MD_cards"
  ADD COLUMN IF NOT EXISTS set_code text,
  ADD COLUMN IF NOT EXISTS hp integer,
  ADD COLUMN IF NOT EXISTS illustrator text;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'cards_hp_check') THEN
    ALTER TABLE "DB_comic_inventory"."MD_cards"
      ADD CONSTRAINT cards_hp_check CHECK (hp IS NULL OR hp BETWEEN 1 AND 99999);
  END IF;
END $$;
