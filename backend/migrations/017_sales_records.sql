-- The shop's own sales book (Shopee, Facebook, pre-order, walk-in, Waseda), loaded from the report workbook by
-- scripts/import-sales.js. One row per item line; lines of one order share group_key. The import replaces every row.
-- kind: sale (counted), no_price (sold, amount not known), excluded (returned, cancelled or a repeated line).
CREATE TABLE IF NOT EXISTS "DB_comic_inventory"."TD_sales_records" (
    id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    kind text NOT NULL CHECK (kind IN ('sale', 'no_price', 'excluded')),
    group_key text NOT NULL,
    sold_on date NOT NULL,
    paid_on date,
    channel text NOT NULL CHECK (channel IN ('shopee', 'preorder', 'facebook', 'walkin', 'waseda')),
    category text NOT NULL CHECK (category IN ('books', 'cards')),
    title text NOT NULL,
    quantity integer CHECK (quantity >= 0),
    amount numeric(12,2),
    order_count smallint DEFAULT 0 NOT NULL CHECK (order_count IN (0, 1)),
    note text,
    source_sheet text NOT NULL,
    source_row integer NOT NULL,
    created_at timestamp with time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    CONSTRAINT td_sales_records_source_unique UNIQUE (source_sheet, source_row)
);
CREATE INDEX IF NOT EXISTS td_sales_records_sold_idx ON "DB_comic_inventory"."TD_sales_records" (sold_on DESC, id);
ALTER TABLE "DB_comic_inventory"."TD_sales_records" ENABLE ROW LEVEL SECURITY;
