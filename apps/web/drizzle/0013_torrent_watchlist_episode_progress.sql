ALTER TABLE "torrent_watchlist" ADD COLUMN IF NOT EXISTS "aired_season" integer;
ALTER TABLE "torrent_watchlist" ADD COLUMN IF NOT EXISTS "aired_episodes" integer;
