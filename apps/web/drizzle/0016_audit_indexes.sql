-- Audit Wave 3 (D4): remove duplicate unique indexes (already backed by UNIQUE constraints)
-- and add missing foreign-key & hot-query indexes.

DROP INDEX IF EXISTS "users_username_idx";--> statement-breakpoint
DROP INDEX IF EXISTS "users_email_idx";--> statement-breakpoint
DROP INDEX IF EXISTS "user_api_keys_key_hash_idx";--> statement-breakpoint

CREATE INDEX IF NOT EXISTS "user_library_entries_anime_idx" ON "user_library_entries" USING btree ("anime_id");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "user_entry_changes_user_idx" ON "user_entry_changes" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "user_lists_anime_idx" ON "user_lists" USING btree ("anime_id");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "notifications_anime_idx" ON "notifications" USING btree ("anime_id");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "torrent_notification_log_user_idx" ON "torrent_notification_log" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "release_watchlist_tmdb_type_idx" ON "release_watchlist_entries" USING btree ("tmdb_id","type");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "torrent_watchlist_due_idx" ON "torrent_watchlist" USING btree ("enabled","last_checked");
