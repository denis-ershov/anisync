ALTER TABLE "release_watchlist_entries"
  ADD COLUMN IF NOT EXISTS "watched_progress" jsonb DEFAULT '{}'::jsonb NOT NULL,
  ADD COLUMN IF NOT EXISTS "aired_episodes_total" integer,
  ADD COLUMN IF NOT EXISTS "total_seasons" integer;
