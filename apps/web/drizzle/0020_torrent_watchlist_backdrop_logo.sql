ALTER TABLE "torrent_watchlist" ADD COLUMN IF NOT EXISTS "backdrop_url" text;
--> statement-breakpoint
ALTER TABLE "torrent_watchlist" ADD COLUMN IF NOT EXISTS "logo_url" text;
