-- Who deleted which book or card, and when. Written in the same transaction as the delete,
-- so a delete without its log line cannot happen. snapshot keeps the whole row as it was.
CREATE TABLE IF NOT EXISTS "DB_comic_inventory"."TD_deletion_log" (
    id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    item_type text NOT NULL CHECK (item_type IN ('book', 'card')),
    item_id bigint NOT NULL,
    name text NOT NULL,
    code text,
    quantity integer,
    locations text,
    movements integer DEFAULT 0 NOT NULL,
    snapshot jsonb NOT NULL,
    deleted_by text NOT NULL,
    deleted_at timestamp with time zone DEFAULT CURRENT_TIMESTAMP NOT NULL
);
CREATE INDEX IF NOT EXISTS td_deletion_log_deleted_at_idx ON "DB_comic_inventory"."TD_deletion_log" (deleted_at DESC);
ALTER TABLE "DB_comic_inventory"."TD_deletion_log" ENABLE ROW LEVEL SECURITY;
