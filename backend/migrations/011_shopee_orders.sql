-- Shopee orders read from the shop's Gmail by the Apps Script in apps-script/shopee-sync.gs.
-- One row per order (latest status wins); each email is recorded once so re-sending is harmless.
-- Only order facts are stored: no addresses or phone numbers.
CREATE TABLE IF NOT EXISTS "DB_comic_inventory"."TD_shopee_orders" (
    id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    order_sn text NOT NULL UNIQUE CHECK (order_sn ~ '^[0-9A-Z]{10,20}$'),
    direction text NOT NULL CHECK (direction IN ('sale', 'purchase')),
    status text NOT NULL CHECK (status IN ('confirmed', 'to_ship', 'shipped', 'delivered', 'completed', 'cancelled', 'other')),
    counterparty text,
    cod boolean DEFAULT false NOT NULL,
    ordered_at timestamp with time zone,
    items jsonb DEFAULT '[]'::jsonb NOT NULL,
    subtotal numeric(12,2),
    shipping numeric(12,2),
    total numeric(12,2),
    last_email_at timestamp with time zone NOT NULL,
    created_at timestamp with time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    updated_at timestamp with time zone DEFAULT CURRENT_TIMESTAMP NOT NULL
);
CREATE INDEX IF NOT EXISTS td_shopee_orders_last_email_idx ON "DB_comic_inventory"."TD_shopee_orders" (last_email_at DESC);

CREATE TABLE IF NOT EXISTS "DB_comic_inventory"."TD_shopee_emails" (
    message_id text PRIMARY KEY CHECK (length(message_id) BETWEEN 1 AND 200),
    order_sn text NOT NULL,
    status text NOT NULL,
    subject text,
    received_at timestamp with time zone NOT NULL,
    created_at timestamp with time zone DEFAULT CURRENT_TIMESTAMP NOT NULL
);
CREATE INDEX IF NOT EXISTS td_shopee_emails_order_idx ON "DB_comic_inventory"."TD_shopee_emails" (order_sn, received_at DESC);

ALTER TABLE "DB_comic_inventory"."TD_shopee_orders" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "DB_comic_inventory"."TD_shopee_emails" ENABLE ROW LEVEL SECURITY;
