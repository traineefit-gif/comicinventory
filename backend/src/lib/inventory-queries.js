import { statusSql } from './stock.js'
import { BOOK_LOW_STOCK_MAX } from '../config.js'

// One row per book with total quantity across shelves and the shelf holding the most copies
export const booksBase = (filter = '') => `
  SELECT id, isbn, title, title_jp, title_en, title_th, author_jp, author_en, author_th, publisher, volume, volume_label, publication_year, publication_language, website_url, notes, categories, cover_url, author, price, cost, location_id, location_code, quantity, ${statusSql('quantity', BOOK_LOW_STOCK_MAX)} AS status
  FROM (
    SELECT bk.id, bk.isbn,
           coalesce(nullif(bk.title_jp, ''), nullif(bs.title_jp, '')) AS title_jp, coalesce(nullif(bk.title_en, ''), nullif(bs.title_en, '')) AS title_en,
           coalesce(nullif(bk.title_th, ''), nullif(bs.title_th, '')) AS title_th,
           bk.author_jp, bk.author_en, bk.author_th, bk.publisher,
           coalesce(nullif(bk.title_en, ''), nullif(bk.title_th, ''), nullif(bk.title_jp, ''), bs.title_en) AS title,
           CASE WHEN bk.volume_label ~ '^[0-9]{1,9}$' THEN bk.volume_label::int END AS volume, bk.volume_label,
           bk.categories, bk.cover_url, bk.price_thb AS price, bk.cost_thb AS cost, bk.publication_year, bk.publication_language, bk.website_url, bk.notes,
           coalesce(nullif(bk.author_en, ''), nullif(bk.author_th, ''), nullif(bk.author_jp, ''), '') AS author,
           inv.quantity, inv.location_id, inv.location_code
    FROM "MD_books" bk LEFT JOIN "MD_book_sets" bs ON bs.id = bk.book_set_id
    -- stock per book in one pass over the inventory (not three subqueries per book): the total, and the shelf holding the most
    LEFT JOIN (
      SELECT i.book_id, sum(i.quantity_on_hand)::int AS quantity,
             (array_agg(l.id ORDER BY i.quantity_on_hand DESC NULLS LAST, i.id) FILTER (WHERE l.id IS NOT NULL))[1] AS location_id,
             (array_agg(l.code ORDER BY i.quantity_on_hand DESC NULLS LAST, i.id) FILTER (WHERE l.id IS NOT NULL))[1] AS location_code
        FROM "TD_book_inventory" i LEFT JOIN "MD_locations" l ON l.id = i.location_id
       GROUP BY i.book_id
    ) inv ON inv.book_id = bk.id
    ${filter}
  ) b`
export const BOOKS_BASE = booksBase()

const collectionCode = "('C' || lpad(id::text, greatest(4, length(id::text)), '0'))"

export const CARDS_BASE = `
  SELECT id, ${collectionCode} AS card_code, title, subtitle, categories, cover_url, price, location_id, location_code, quantity,
         card_set_id, set_game, set_code, set_name, product_type, ean13, units_per, finish, card_condition, card_number, rarity, language, hp, illustrator, product_code,
         name_th, name_en, name_jp, ${statusSql('quantity')} AS status
  FROM (
    SELECT c.id, c.title, c.subtitle, c.categories, c.cover_url, c.price_thb AS price, c.location_id, l.code AS location_code, c.quantity_on_hand AS quantity,
           c.card_set_id, cs.game AS set_game, coalesce(cs.code, c.set_code) AS set_code, coalesce(cs.name, c.set_name) AS set_name,
           c.product_type, c.ean13, c.units_per, c.finish, c.card_condition, c.card_number, c.rarity, c.language, c.hp, c.illustrator, c.product_code,
           c.name_th, c.name_en, c.name_jp
    FROM "MD_cards" c LEFT JOIN "MD_locations" l ON l.id = c.location_id LEFT JOIN "MD_card_sets" cs ON cs.id = c.card_set_id
  ) c`
