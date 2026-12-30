CREATE TABLE IF NOT EXISTS "anime_id_mappings" (
	"id" serial PRIMARY KEY NOT NULL,
	"anilist_id" integer NOT NULL,
	"mal_id" integer,
	"anidb_id" integer,
	"tvdb_id" integer,
	"tmdb_tv_id" integer,
	"tmdb_movie_id" integer,
	"media_type" text,
	"source_hash" text,
	"updated_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "anime_id_mappings_anilist_idx" ON "anime_id_mappings" USING btree ("anilist_id");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "anime_id_mappings_mal_idx" ON "anime_id_mappings" USING btree ("mal_id");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "anime_id_mappings_anidb_idx" ON "anime_id_mappings" USING btree ("anidb_id");
