ALTER TABLE "torrent_watchlist" ADD COLUMN IF NOT EXISTS "locked_metadata_fields" jsonb DEFAULT '[]'::jsonb NOT NULL;
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "media_visual_cache" (
	"id" serial PRIMARY KEY NOT NULL,
	"entity_type" text NOT NULL,
	"entity_key" text NOT NULL,
	"backdrop_url" text,
	"is_clean_backdrop" boolean DEFAULT true NOT NULL,
	"logo_url" text,
	"logo_lang" text,
	"tmdb_id" integer,
	"media_type" text,
	"updated_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "media_visual_cache_entity_idx" ON "media_visual_cache" USING btree ("entity_type","entity_key");
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "media_assets" (
	"hash" text PRIMARY KEY NOT NULL,
	"source_url" text NOT NULL,
	"kind" text NOT NULL,
	"content_type" text,
	"byte_size" integer,
	"updated_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "media_assets_updated_idx" ON "media_assets" USING btree ("updated_at");
