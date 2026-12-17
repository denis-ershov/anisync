CREATE TABLE IF NOT EXISTS "user_game_settings" (
	"id" serial PRIMARY KEY NOT NULL,
	"user_id" integer NOT NULL,
	"enabled" boolean DEFAULT false NOT NULL,
	"use_server_credentials" boolean DEFAULT false NOT NULL,
	"client_id_enc" text,
	"client_secret_enc" text,
	"key_version" integer DEFAULT 1 NOT NULL,
	"verified_at" timestamp,
	"last_error" text,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL,
	CONSTRAINT "user_game_settings_user_id_unique" UNIQUE("user_id")
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "game_library_entries" (
	"id" serial PRIMARY KEY NOT NULL,
	"user_id" integer NOT NULL,
	"igdb_id" integer NOT NULL,
	"slug" text,
	"title" text NOT NULL,
	"cover_url" text,
	"backdrop_url" text,
	"release_year" integer,
	"first_release_date" text,
	"genres" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"platforms" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"igdb_rating" double precision,
	"status" text DEFAULT 'plan' NOT NULL,
	"platform_id" integer,
	"platform_name" text,
	"personal_rating" integer,
	"hours_played" double precision,
	"notes" text,
	"added_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "user_game_settings" ADD CONSTRAINT "user_game_settings_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;
--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "game_library_entries" ADD CONSTRAINT "game_library_entries_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "game_library_entries_user_igdb_idx" ON "game_library_entries" USING btree ("user_id","igdb_id");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "game_library_entries_user_status_updated_idx" ON "game_library_entries" USING btree ("user_id","status","updated_at");
