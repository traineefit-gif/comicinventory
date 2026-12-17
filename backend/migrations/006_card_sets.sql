-- Card sets / expansions (e.g. "ONE PIECE CARD GAME" · OP-01 · Romance Dawn).
-- A card belongs to at most one set; removing a set keeps its cards (card_set_id becomes NULL).
CREATE TABLE IF NOT EXISTS "DB_comic_inventory"."MD_card_sets" (
    id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    game text NOT NULL CHECK (btrim(game) <> ''),
    code text NOT NULL CHECK (btrim(code) <> ''),
    name text,
    release_year integer CHECK (release_year BETWEEN 1900 AND 9999),
    created_at timestamp with time zone DEFAULT CURRENT_TIMESTAMP NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS md_card_sets_game_code_key ON "DB_comic_inventory"."MD_card_sets" (lower(game), lower(code));

ALTER TABLE "DB_comic_inventory"."MD_cards"
  ADD COLUMN IF NOT EXISTS card_set_id bigint REFERENCES "DB_comic_inventory"."MD_card_sets" (id) ON DELETE SET NULL;
CREATE INDEX IF NOT EXISTS md_cards_card_set_id_idx ON "DB_comic_inventory"."MD_cards" (card_set_id);
