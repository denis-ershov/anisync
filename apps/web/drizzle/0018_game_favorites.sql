ALTER TABLE "game_library_entries" ADD COLUMN "favorite" boolean DEFAULT false NOT NULL;
--> statement-breakpoint
CREATE INDEX "game_library_entries_game_rating_idx" ON "game_library_entries" ("igdb_id", "personal_rating");
