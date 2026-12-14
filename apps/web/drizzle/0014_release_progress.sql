ALTER TABLE "release_watchlist_entries"
  ADD COLUMN IF NOT EXISTS "watched_season" integer,
  ADD COLUMN IF NOT EXISTS "watched_episodes" integer DEFAULT 0 NOT NULL;
