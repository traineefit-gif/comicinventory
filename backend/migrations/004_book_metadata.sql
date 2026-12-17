ALTER TABLE "DB_comic_inventory"."MD_books"
  ADD COLUMN IF NOT EXISTS publication_language varchar(80),
  ADD COLUMN IF NOT EXISTS website_url varchar(2048);
