--
-- PostgreSQL database dump
--


-- Dumped from database version 18.1
-- Dumped by pg_dump version 18.1

SET statement_timeout = 0;
SET lock_timeout = 0;
SET idle_in_transaction_session_timeout = 0;
SET client_encoding = 'UTF8';
SET standard_conforming_strings = on;
SELECT pg_catalog.set_config('search_path', '', false);
SET check_function_bodies = false;
SET xmloption = content;
SET client_min_messages = warning;
SET row_security = off;

--
-- Name: "DB_comic_inventory"; Type: SCHEMA; Schema: -; Owner: -
--

CREATE SCHEMA "DB_comic_inventory";


SET default_tablespace = '';

SET default_table_access_method = heap;

--
-- Name: book_inventory; Type: TABLE; Schema: "DB_comic_inventory"; Owner: -
--

CREATE TABLE "DB_comic_inventory"."TD_book_inventory" (
    id bigint NOT NULL,
    book_id bigint NOT NULL,
    location_id bigint,
    quantity_on_hand integer,
    updated_at timestamp with time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    CONSTRAINT book_inventory_quantity_on_hand_check CHECK ((quantity_on_hand >= 0))
);


--
-- Name: book_inventory_id_seq; Type: SEQUENCE; Schema: "DB_comic_inventory"; Owner: -
--

ALTER TABLE "DB_comic_inventory"."TD_book_inventory" ALTER COLUMN id ADD GENERATED ALWAYS AS IDENTITY (
    SEQUENCE NAME "DB_comic_inventory".book_inventory_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1
);


--
-- Name: book_set_listing_books; Type: TABLE; Schema: "DB_comic_inventory"; Owner: -
--

CREATE TABLE "DB_comic_inventory"."MD_book_set_listing_books" (
    listing_id bigint NOT NULL,
    book_id bigint NOT NULL,
    book_set_id bigint NOT NULL
);


--
-- Name: book_set_listings; Type: TABLE; Schema: "DB_comic_inventory"; Owner: -
--

CREATE TABLE "DB_comic_inventory"."MD_book_set_listings" (
    id bigint NOT NULL,
    book_set_id bigint NOT NULL,
    channel text NOT NULL,
    sku text,
    volume_range_label text,
    condition_label text,
    price_thb numeric(12,2),
    listing_url text,
    notes text,
    updated_at timestamp with time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    title text,
    quantity_on_hand integer,
    CONSTRAINT book_set_listings_channel_check CHECK ((btrim(channel) <> ''::text)),
    CONSTRAINT book_set_listings_price_thb_check CHECK (((price_thb >= (0)::numeric) AND (price_thb <> 'NaN'::numeric))),
    CONSTRAINT book_set_listings_quantity_on_hand_check CHECK ((quantity_on_hand >= 0)),
    CONSTRAINT book_set_listings_sku_check CHECK ((btrim(sku) <> ''::text))
);


--
-- Name: book_set_listings_id_seq; Type: SEQUENCE; Schema: "DB_comic_inventory"; Owner: -
--

ALTER TABLE "DB_comic_inventory"."MD_book_set_listings" ALTER COLUMN id ADD GENERATED ALWAYS AS IDENTITY (
    SEQUENCE NAME "DB_comic_inventory".book_set_listings_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1
);


--
-- Name: book_sets; Type: TABLE; Schema: "DB_comic_inventory"; Owner: -
--

CREATE TABLE "DB_comic_inventory"."MD_book_sets" (
    id bigint NOT NULL,
    title_jp text,
    title_en text,
    title_th text,
    CONSTRAINT book_sets_has_title CHECK ((COALESCE(NULLIF(btrim(title_jp), ''::text), NULLIF(btrim(title_en), ''::text), NULLIF(btrim(title_th), ''::text)) IS NOT NULL))
);


--
-- Name: book_sets_id_seq; Type: SEQUENCE; Schema: "DB_comic_inventory"; Owner: -
--

ALTER TABLE "DB_comic_inventory"."MD_book_sets" ALTER COLUMN id ADD GENERATED ALWAYS AS IDENTITY (
    SEQUENCE NAME "DB_comic_inventory".book_sets_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1
);


--
-- Name: books; Type: TABLE; Schema: "DB_comic_inventory"; Owner: -
--

CREATE TABLE "DB_comic_inventory"."MD_books" (
    id bigint NOT NULL,
    book_set_id bigint,
    isbn text,
    title_jp text,
    title_en text,
    title_th text,
    author_jp text,
    author_en text,
    publisher text,
    volume_label text,
    series_volume_count_label text,
    publication_year smallint,
    notes text,
    author_th text,
    cover_url text,
    price_thb numeric(12,2),
    categories text[] DEFAULT '{}'::text[] NOT NULL,
    CONSTRAINT books_isbn_format CHECK ((isbn ~ '^([0-9]{13}|[0-9]{9}[0-9X])$'::text)),
    CONSTRAINT books_price_thb_check CHECK ((price_thb >= (0)::numeric)),
    CONSTRAINT books_publication_year_check CHECK (((publication_year >= 1) AND (publication_year <= 9999)))
);


--
-- Name: books_id_seq; Type: SEQUENCE; Schema: "DB_comic_inventory"; Owner: -
--

ALTER TABLE "DB_comic_inventory"."MD_books" ALTER COLUMN id ADD GENERATED ALWAYS AS IDENTITY (
    SEQUENCE NAME "DB_comic_inventory".books_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1
);


--
-- Name: cards; Type: TABLE; Schema: "DB_comic_inventory"; Owner: -
--

CREATE TABLE "DB_comic_inventory"."MD_cards" (
    id bigint NOT NULL,
    title text NOT NULL,
    subtitle text,
    categories text[] DEFAULT '{}'::text[] NOT NULL,
    cover_url text,
    location_id bigint,
    quantity_on_hand integer,
    updated_at timestamp with time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    price_thb numeric(10,2),
    CONSTRAINT cards_price_thb_check CHECK ((price_thb >= (0)::numeric)),
    CONSTRAINT cards_quantity_on_hand_check CHECK ((quantity_on_hand >= 0)),
    CONSTRAINT cards_title_check CHECK ((btrim(title) <> ''::text))
);


--
-- Name: cards_id_seq; Type: SEQUENCE; Schema: "DB_comic_inventory"; Owner: -
--

ALTER TABLE "DB_comic_inventory"."MD_cards" ALTER COLUMN id ADD GENERATED ALWAYS AS IDENTITY (
    SEQUENCE NAME "DB_comic_inventory".cards_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1
);


--
-- Name: locations; Type: TABLE; Schema: "DB_comic_inventory"; Owner: -
--

CREATE TABLE "DB_comic_inventory"."MD_locations" (
    id bigint NOT NULL,
    code text NOT NULL,
    zone text,
    status text DEFAULT 'active'::text NOT NULL,
    capacity integer DEFAULT 100 NOT NULL,
    floor integer,
    CONSTRAINT locations_capacity_check CHECK ((capacity > 0)),
    CONSTRAINT locations_code_check CHECK ((btrim(code) <> ''::text)),
    CONSTRAINT locations_floor_check CHECK (((floor >= 1) AND (floor <= 99))),
    CONSTRAINT locations_status_check CHECK ((status = ANY (ARRAY['active'::text, 'inactive'::text])))
);


--
-- Name: locations_id_seq; Type: SEQUENCE; Schema: "DB_comic_inventory"; Owner: -
--

ALTER TABLE "DB_comic_inventory"."MD_locations" ALTER COLUMN id ADD GENERATED ALWAYS AS IDENTITY (
    SEQUENCE NAME "DB_comic_inventory".locations_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1
);


--
-- Name: price_history; Type: TABLE; Schema: "DB_comic_inventory"; Owner: -
--

CREATE TABLE "DB_comic_inventory"."TD_price_history" (
    id bigint NOT NULL,
    book_id bigint NOT NULL,
    old_price numeric(12,2),
    new_price numeric(12,2) NOT NULL,
    changed_at timestamp with time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    CONSTRAINT price_history_new_price_check CHECK ((new_price >= (0)::numeric)),
    CONSTRAINT price_history_old_price_check CHECK ((old_price >= (0)::numeric))
);


--
-- Name: price_history_id_seq; Type: SEQUENCE; Schema: "DB_comic_inventory"; Owner: -
--

ALTER TABLE "DB_comic_inventory"."TD_price_history" ALTER COLUMN id ADD GENERATED ALWAYS AS IDENTITY (
    SEQUENCE NAME "DB_comic_inventory".price_history_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1
);


--
-- Name: stock_movements; Type: TABLE; Schema: "DB_comic_inventory"; Owner: -
--

CREATE TABLE "DB_comic_inventory"."TD_stock_movements" (
    id bigint NOT NULL,
    activity text NOT NULL,
    book_id bigint,
    card_id bigint,
    book_set_listing_id bigint,
    quantity integer,
    from_location_id bigint,
    to_location_id bigint,
    receipt_id bigint,
    note text,
    operator text,
    occurred_at timestamp with time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    unit_price numeric(10,2),
    purpose text,
    CONSTRAINT stock_movements_activity_check CHECK ((activity = ANY (ARRAY['receive'::text, 'issue'::text, 'set'::text, 'shelve'::text]))),
    CONSTRAINT stock_movements_one_item CHECK ((((activity = 'shelve'::text) AND (num_nonnulls(book_id, card_id, book_set_listing_id) <= 1)) OR ((activity <> 'shelve'::text) AND (num_nonnulls(book_id, card_id, book_set_listing_id) = 1)))),
    CONSTRAINT stock_movements_purpose_check CHECK ((purpose = ANY (ARRAY['sale'::text, 'use'::text, 'other'::text]))),
    CONSTRAINT stock_movements_unit_price_check CHECK ((unit_price >= (0)::numeric))
);


--
-- Name: stock_movements_id_seq; Type: SEQUENCE; Schema: "DB_comic_inventory"; Owner: -
--

ALTER TABLE "DB_comic_inventory"."TD_stock_movements" ALTER COLUMN id ADD GENERATED ALWAYS AS IDENTITY (
    SEQUENCE NAME "DB_comic_inventory".stock_movements_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1
);


--
-- Name: stock_receipt_items; Type: TABLE; Schema: "DB_comic_inventory"; Owner: -
--

CREATE TABLE "DB_comic_inventory"."TD_stock_receipt_items" (
    id bigint NOT NULL,
    receipt_id bigint NOT NULL,
    book_id bigint,
    location_id bigint,
    quantity integer NOT NULL,
    cost_price numeric(12,2) NOT NULL,
    card_id bigint,
    CONSTRAINT stock_receipt_items_cost_price_check CHECK ((cost_price >= (0)::numeric)),
    CONSTRAINT stock_receipt_items_one_item CHECK ((num_nonnulls(book_id, card_id) = 1)),
    CONSTRAINT stock_receipt_items_quantity_check CHECK ((quantity > 0))
);


--
-- Name: stock_receipt_items_id_seq; Type: SEQUENCE; Schema: "DB_comic_inventory"; Owner: -
--

ALTER TABLE "DB_comic_inventory"."TD_stock_receipt_items" ALTER COLUMN id ADD GENERATED ALWAYS AS IDENTITY (
    SEQUENCE NAME "DB_comic_inventory".stock_receipt_items_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1
);


--
-- Name: stock_receipts; Type: TABLE; Schema: "DB_comic_inventory"; Owner: -
--

CREATE TABLE "DB_comic_inventory"."TD_stock_receipts" (
    id bigint NOT NULL,
    receipt_no text NOT NULL,
    received_at timestamp with time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    operator text
);


--
-- Name: stock_receipts_id_seq; Type: SEQUENCE; Schema: "DB_comic_inventory"; Owner: -
--

ALTER TABLE "DB_comic_inventory"."TD_stock_receipts" ALTER COLUMN id ADD GENERATED ALWAYS AS IDENTITY (
    SEQUENCE NAME "DB_comic_inventory".stock_receipts_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1
);


--
-- Name: v_books_stock; Type: VIEW; Schema: "DB_comic_inventory"; Owner: -
--

CREATE VIEW "DB_comic_inventory"."SD_books_stock" AS
SELECT
    NULL::bigint AS id,
    NULL::text AS isbn,
    NULL::text AS title,
    NULL::text AS volume_label,
    NULL::text AS series,
    NULL::text[] AS categories,
    NULL::numeric(12,2) AS price_thb,
    NULL::integer AS quantity,
    NULL::text AS locations,
    NULL::text AS status;


--
-- Name: v_cards_stock; Type: VIEW; Schema: "DB_comic_inventory"; Owner: -
--

CREATE VIEW "DB_comic_inventory"."SD_cards_stock" AS
 SELECT c.id,
    c.title,
    c.subtitle,
    c.categories,
    l.code AS location,
    c.quantity_on_hand AS quantity,
        CASE
            WHEN (COALESCE(c.quantity_on_hand, 0) = 0) THEN 'out_of_stock'::text
            WHEN (c.quantity_on_hand <= 5) THEN 'low_stock'::text
            ELSE 'in_stock'::text
        END AS status
   FROM ("DB_comic_inventory"."MD_cards" c
     LEFT JOIN "DB_comic_inventory"."MD_locations" l ON ((l.id = c.location_id)));


--
-- Name: v_locations_status; Type: VIEW; Schema: "DB_comic_inventory"; Owner: -
--

CREATE VIEW "DB_comic_inventory"."SD_locations_status" AS
 SELECT id,
    code,
    zone,
        CASE
            WHEN (status = 'inactive'::text) THEN 'inactive'::text
            WHEN ((NOT (EXISTS ( SELECT 1
               FROM "DB_comic_inventory"."TD_book_inventory" i
              WHERE ((i.location_id = l.id) AND (i.quantity_on_hand > 0))))) AND (NOT (EXISTS ( SELECT 1
               FROM "DB_comic_inventory"."MD_cards" c
              WHERE ((c.location_id = l.id) AND (c.quantity_on_hand > 0)))))) THEN 'empty'::text
            ELSE 'active'::text
        END AS status,
    floor
   FROM "DB_comic_inventory"."MD_locations" l;


--
-- Name: v_sets_stock; Type: VIEW; Schema: "DB_comic_inventory"; Owner: -
--

CREATE VIEW "DB_comic_inventory"."SD_sets_stock" AS
 SELECT id,
    title,
    volume_range_label AS volume_range,
    channel,
    sku,
    price_thb,
    quantity_on_hand AS quantity,
    ( SELECT count(*) AS count
           FROM "DB_comic_inventory"."MD_book_set_listing_books" x
          WHERE (x.listing_id = s.id)) AS books_in_set,
        CASE
            WHEN (COALESCE(quantity_on_hand, 0) = 0) THEN 'out_of_stock'::text
            WHEN (quantity_on_hand <= 5) THEN 'low_stock'::text
            ELSE 'in_stock'::text
        END AS status
   FROM "DB_comic_inventory"."MD_book_set_listings" s;


--
-- Name: book_inventory book_inventory_book_location_unique; Type: CONSTRAINT; Schema: "DB_comic_inventory"; Owner: -
--

ALTER TABLE ONLY "DB_comic_inventory"."TD_book_inventory"
    ADD CONSTRAINT book_inventory_book_location_unique UNIQUE NULLS NOT DISTINCT (book_id, location_id);


--
-- Name: book_inventory book_inventory_pkey; Type: CONSTRAINT; Schema: "DB_comic_inventory"; Owner: -
--

ALTER TABLE ONLY "DB_comic_inventory"."TD_book_inventory"
    ADD CONSTRAINT book_inventory_pkey PRIMARY KEY (id);


--
-- Name: book_set_listing_books book_set_listing_books_pkey; Type: CONSTRAINT; Schema: "DB_comic_inventory"; Owner: -
--

ALTER TABLE ONLY "DB_comic_inventory"."MD_book_set_listing_books"
    ADD CONSTRAINT book_set_listing_books_pkey PRIMARY KEY (listing_id, book_id);


--
-- Name: book_set_listings book_set_listings_id_book_set_unique; Type: CONSTRAINT; Schema: "DB_comic_inventory"; Owner: -
--

ALTER TABLE ONLY "DB_comic_inventory"."MD_book_set_listings"
    ADD CONSTRAINT book_set_listings_id_book_set_unique UNIQUE (id, book_set_id);


--
-- Name: book_set_listings book_set_listings_pkey; Type: CONSTRAINT; Schema: "DB_comic_inventory"; Owner: -
--

ALTER TABLE ONLY "DB_comic_inventory"."MD_book_set_listings"
    ADD CONSTRAINT book_set_listings_pkey PRIMARY KEY (id);


--
-- Name: book_sets book_sets_pkey; Type: CONSTRAINT; Schema: "DB_comic_inventory"; Owner: -
--

ALTER TABLE ONLY "DB_comic_inventory"."MD_book_sets"
    ADD CONSTRAINT book_sets_pkey PRIMARY KEY (id);


--
-- Name: books books_id_book_set_unique; Type: CONSTRAINT; Schema: "DB_comic_inventory"; Owner: -
--

ALTER TABLE ONLY "DB_comic_inventory"."MD_books"
    ADD CONSTRAINT books_id_book_set_unique UNIQUE (id, book_set_id);


--
-- Name: books books_isbn_key; Type: CONSTRAINT; Schema: "DB_comic_inventory"; Owner: -
--

ALTER TABLE ONLY "DB_comic_inventory"."MD_books"
    ADD CONSTRAINT books_isbn_key UNIQUE (isbn);


--
-- Name: books books_pkey; Type: CONSTRAINT; Schema: "DB_comic_inventory"; Owner: -
--

ALTER TABLE ONLY "DB_comic_inventory"."MD_books"
    ADD CONSTRAINT books_pkey PRIMARY KEY (id);


--
-- Name: cards cards_pkey; Type: CONSTRAINT; Schema: "DB_comic_inventory"; Owner: -
--

ALTER TABLE ONLY "DB_comic_inventory"."MD_cards"
    ADD CONSTRAINT cards_pkey PRIMARY KEY (id);


--
-- Name: locations locations_code_key; Type: CONSTRAINT; Schema: "DB_comic_inventory"; Owner: -
--

ALTER TABLE ONLY "DB_comic_inventory"."MD_locations"
    ADD CONSTRAINT locations_code_key UNIQUE (code);


--
-- Name: locations locations_pkey; Type: CONSTRAINT; Schema: "DB_comic_inventory"; Owner: -
--

ALTER TABLE ONLY "DB_comic_inventory"."MD_locations"
    ADD CONSTRAINT locations_pkey PRIMARY KEY (id);


--
-- Name: price_history price_history_pkey; Type: CONSTRAINT; Schema: "DB_comic_inventory"; Owner: -
--

ALTER TABLE ONLY "DB_comic_inventory"."TD_price_history"
    ADD CONSTRAINT price_history_pkey PRIMARY KEY (id);


--
-- Name: stock_movements stock_movements_pkey; Type: CONSTRAINT; Schema: "DB_comic_inventory"; Owner: -
--

ALTER TABLE ONLY "DB_comic_inventory"."TD_stock_movements"
    ADD CONSTRAINT stock_movements_pkey PRIMARY KEY (id);


--
-- Name: stock_receipt_items stock_receipt_items_pkey; Type: CONSTRAINT; Schema: "DB_comic_inventory"; Owner: -
--

ALTER TABLE ONLY "DB_comic_inventory"."TD_stock_receipt_items"
    ADD CONSTRAINT stock_receipt_items_pkey PRIMARY KEY (id);


--
-- Name: stock_receipts stock_receipts_pkey; Type: CONSTRAINT; Schema: "DB_comic_inventory"; Owner: -
--

ALTER TABLE ONLY "DB_comic_inventory"."TD_stock_receipts"
    ADD CONSTRAINT stock_receipts_pkey PRIMARY KEY (id);


--
-- Name: stock_receipts stock_receipts_receipt_no_key; Type: CONSTRAINT; Schema: "DB_comic_inventory"; Owner: -
--

ALTER TABLE ONLY "DB_comic_inventory"."TD_stock_receipts"
    ADD CONSTRAINT stock_receipts_receipt_no_key UNIQUE (receipt_no);


--
-- Name: book_inventory_location_idx; Type: INDEX; Schema: "DB_comic_inventory"; Owner: -
--

CREATE INDEX book_inventory_location_idx ON "DB_comic_inventory"."TD_book_inventory" USING btree (location_id);


--
-- Name: book_set_listing_books_book_idx; Type: INDEX; Schema: "DB_comic_inventory"; Owner: -
--

CREATE INDEX book_set_listing_books_book_idx ON "DB_comic_inventory"."MD_book_set_listing_books" USING btree (book_id, book_set_id);


--
-- Name: book_set_listings_book_set_idx; Type: INDEX; Schema: "DB_comic_inventory"; Owner: -
--

CREATE INDEX book_set_listings_book_set_idx ON "DB_comic_inventory"."MD_book_set_listings" USING btree (book_set_id);


--
-- Name: book_set_listings_channel_sku_idx; Type: INDEX; Schema: "DB_comic_inventory"; Owner: -
--

CREATE INDEX book_set_listings_channel_sku_idx ON "DB_comic_inventory"."MD_book_set_listings" USING btree (channel, sku);


--
-- Name: books_book_set_idx; Type: INDEX; Schema: "DB_comic_inventory"; Owner: -
--

CREATE INDEX books_book_set_idx ON "DB_comic_inventory"."MD_books" USING btree (book_set_id);


--
-- Name: cards_location_idx; Type: INDEX; Schema: "DB_comic_inventory"; Owner: -
--

CREATE INDEX cards_location_idx ON "DB_comic_inventory"."MD_cards" USING btree (location_id);


--
-- Name: price_history_book_idx; Type: INDEX; Schema: "DB_comic_inventory"; Owner: -
--

CREATE INDEX price_history_book_idx ON "DB_comic_inventory"."TD_price_history" USING btree (book_id, changed_at);


--
-- Name: stock_movements_book_idx; Type: INDEX; Schema: "DB_comic_inventory"; Owner: -
--

CREATE INDEX stock_movements_book_idx ON "DB_comic_inventory"."TD_stock_movements" USING btree (book_id);


--
-- Name: stock_movements_card_idx; Type: INDEX; Schema: "DB_comic_inventory"; Owner: -
--

CREATE INDEX stock_movements_card_idx ON "DB_comic_inventory"."TD_stock_movements" USING btree (card_id);


--
-- Name: stock_movements_occurred_idx; Type: INDEX; Schema: "DB_comic_inventory"; Owner: -
--

CREATE INDEX stock_movements_occurred_idx ON "DB_comic_inventory"."TD_stock_movements" USING btree (occurred_at DESC);


--
-- Name: stock_receipt_items_receipt_idx; Type: INDEX; Schema: "DB_comic_inventory"; Owner: -
--

CREATE INDEX stock_receipt_items_receipt_idx ON "DB_comic_inventory"."TD_stock_receipt_items" USING btree (receipt_id);


--
-- Name: v_books_stock _RETURN; Type: RULE; Schema: "DB_comic_inventory"; Owner: -
--

CREATE OR REPLACE VIEW "DB_comic_inventory"."SD_books_stock" AS
 SELECT b.id,
    b.isbn,
    b.title_en AS title,
    b.volume_label,
    bs.title_en AS series,
    b.categories,
    b.price_thb,
    (sum(i.quantity_on_hand))::integer AS quantity,
    string_agg(DISTINCT l.code, ', '::text ORDER BY l.code) AS locations,
        CASE
            WHEN (COALESCE(sum(i.quantity_on_hand), (0)::bigint) = 0) THEN 'out_of_stock'::text
            WHEN (sum(i.quantity_on_hand) <= 5) THEN 'low_stock'::text
            ELSE 'in_stock'::text
        END AS status
   FROM ((("DB_comic_inventory"."MD_books" b
     LEFT JOIN "DB_comic_inventory"."MD_book_sets" bs ON ((bs.id = b.book_set_id)))
     LEFT JOIN "DB_comic_inventory"."TD_book_inventory" i ON ((i.book_id = b.id)))
     LEFT JOIN "DB_comic_inventory"."MD_locations" l ON ((l.id = i.location_id)))
  GROUP BY b.id, bs.title_en;


--
-- Name: book_inventory book_inventory_book_id_fkey; Type: FK CONSTRAINT; Schema: "DB_comic_inventory"; Owner: -
--

ALTER TABLE ONLY "DB_comic_inventory"."TD_book_inventory"
    ADD CONSTRAINT book_inventory_book_id_fkey FOREIGN KEY (book_id) REFERENCES "DB_comic_inventory"."MD_books"(id);


--
-- Name: book_inventory book_inventory_location_id_fkey; Type: FK CONSTRAINT; Schema: "DB_comic_inventory"; Owner: -
--

ALTER TABLE ONLY "DB_comic_inventory"."TD_book_inventory"
    ADD CONSTRAINT book_inventory_location_id_fkey FOREIGN KEY (location_id) REFERENCES "DB_comic_inventory"."MD_locations"(id);


--
-- Name: book_set_listing_books book_set_listing_books_book_fk; Type: FK CONSTRAINT; Schema: "DB_comic_inventory"; Owner: -
--

ALTER TABLE ONLY "DB_comic_inventory"."MD_book_set_listing_books"
    ADD CONSTRAINT book_set_listing_books_book_fk FOREIGN KEY (book_id, book_set_id) REFERENCES "DB_comic_inventory"."MD_books"(id, book_set_id);


--
-- Name: book_set_listing_books book_set_listing_books_listing_fk; Type: FK CONSTRAINT; Schema: "DB_comic_inventory"; Owner: -
--

ALTER TABLE ONLY "DB_comic_inventory"."MD_book_set_listing_books"
    ADD CONSTRAINT book_set_listing_books_listing_fk FOREIGN KEY (listing_id, book_set_id) REFERENCES "DB_comic_inventory"."MD_book_set_listings"(id, book_set_id) ON DELETE CASCADE;


--
-- Name: book_set_listings book_set_listings_book_set_id_fkey; Type: FK CONSTRAINT; Schema: "DB_comic_inventory"; Owner: -
--

ALTER TABLE ONLY "DB_comic_inventory"."MD_book_set_listings"
    ADD CONSTRAINT book_set_listings_book_set_id_fkey FOREIGN KEY (book_set_id) REFERENCES "DB_comic_inventory"."MD_book_sets"(id);


--
-- Name: books books_book_set_id_fkey; Type: FK CONSTRAINT; Schema: "DB_comic_inventory"; Owner: -
--

ALTER TABLE ONLY "DB_comic_inventory"."MD_books"
    ADD CONSTRAINT books_book_set_id_fkey FOREIGN KEY (book_set_id) REFERENCES "DB_comic_inventory"."MD_book_sets"(id);


--
-- Name: cards cards_location_id_fkey; Type: FK CONSTRAINT; Schema: "DB_comic_inventory"; Owner: -
--

ALTER TABLE ONLY "DB_comic_inventory"."MD_cards"
    ADD CONSTRAINT cards_location_id_fkey FOREIGN KEY (location_id) REFERENCES "DB_comic_inventory"."MD_locations"(id);


--
-- Name: price_history price_history_book_id_fkey; Type: FK CONSTRAINT; Schema: "DB_comic_inventory"; Owner: -
--

ALTER TABLE ONLY "DB_comic_inventory"."TD_price_history"
    ADD CONSTRAINT price_history_book_id_fkey FOREIGN KEY (book_id) REFERENCES "DB_comic_inventory"."MD_books"(id);


--
-- Name: stock_movements stock_movements_book_id_fkey; Type: FK CONSTRAINT; Schema: "DB_comic_inventory"; Owner: -
--

ALTER TABLE ONLY "DB_comic_inventory"."TD_stock_movements"
    ADD CONSTRAINT stock_movements_book_id_fkey FOREIGN KEY (book_id) REFERENCES "DB_comic_inventory"."MD_books"(id);


--
-- Name: stock_movements stock_movements_book_set_listing_id_fkey; Type: FK CONSTRAINT; Schema: "DB_comic_inventory"; Owner: -
--

ALTER TABLE ONLY "DB_comic_inventory"."TD_stock_movements"
    ADD CONSTRAINT stock_movements_book_set_listing_id_fkey FOREIGN KEY (book_set_listing_id) REFERENCES "DB_comic_inventory"."MD_book_set_listings"(id);


--
-- Name: stock_movements stock_movements_card_id_fkey; Type: FK CONSTRAINT; Schema: "DB_comic_inventory"; Owner: -
--

ALTER TABLE ONLY "DB_comic_inventory"."TD_stock_movements"
    ADD CONSTRAINT stock_movements_card_id_fkey FOREIGN KEY (card_id) REFERENCES "DB_comic_inventory"."MD_cards"(id);


--
-- Name: stock_movements stock_movements_from_location_id_fkey; Type: FK CONSTRAINT; Schema: "DB_comic_inventory"; Owner: -
--

ALTER TABLE ONLY "DB_comic_inventory"."TD_stock_movements"
    ADD CONSTRAINT stock_movements_from_location_id_fkey FOREIGN KEY (from_location_id) REFERENCES "DB_comic_inventory"."MD_locations"(id);


--
-- Name: stock_movements stock_movements_receipt_id_fkey; Type: FK CONSTRAINT; Schema: "DB_comic_inventory"; Owner: -
--

ALTER TABLE ONLY "DB_comic_inventory"."TD_stock_movements"
    ADD CONSTRAINT stock_movements_receipt_id_fkey FOREIGN KEY (receipt_id) REFERENCES "DB_comic_inventory"."TD_stock_receipts"(id);


--
-- Name: stock_movements stock_movements_to_location_id_fkey; Type: FK CONSTRAINT; Schema: "DB_comic_inventory"; Owner: -
--

ALTER TABLE ONLY "DB_comic_inventory"."TD_stock_movements"
    ADD CONSTRAINT stock_movements_to_location_id_fkey FOREIGN KEY (to_location_id) REFERENCES "DB_comic_inventory"."MD_locations"(id);


--
-- Name: stock_receipt_items stock_receipt_items_book_id_fkey; Type: FK CONSTRAINT; Schema: "DB_comic_inventory"; Owner: -
--

ALTER TABLE ONLY "DB_comic_inventory"."TD_stock_receipt_items"
    ADD CONSTRAINT stock_receipt_items_book_id_fkey FOREIGN KEY (book_id) REFERENCES "DB_comic_inventory"."MD_books"(id);


--
-- Name: stock_receipt_items stock_receipt_items_card_id_fkey; Type: FK CONSTRAINT; Schema: "DB_comic_inventory"; Owner: -
--

ALTER TABLE ONLY "DB_comic_inventory"."TD_stock_receipt_items"
    ADD CONSTRAINT stock_receipt_items_card_id_fkey FOREIGN KEY (card_id) REFERENCES "DB_comic_inventory"."MD_cards"(id);


--
-- Name: stock_receipt_items stock_receipt_items_location_id_fkey; Type: FK CONSTRAINT; Schema: "DB_comic_inventory"; Owner: -
--

ALTER TABLE ONLY "DB_comic_inventory"."TD_stock_receipt_items"
    ADD CONSTRAINT stock_receipt_items_location_id_fkey FOREIGN KEY (location_id) REFERENCES "DB_comic_inventory"."MD_locations"(id);


--
-- Name: stock_receipt_items stock_receipt_items_receipt_id_fkey; Type: FK CONSTRAINT; Schema: "DB_comic_inventory"; Owner: -
--

ALTER TABLE ONLY "DB_comic_inventory"."TD_stock_receipt_items"
    ADD CONSTRAINT stock_receipt_items_receipt_id_fkey FOREIGN KEY (receipt_id) REFERENCES "DB_comic_inventory"."TD_stock_receipts"(id) ON DELETE CASCADE;


--
-- PostgreSQL database dump complete
--


