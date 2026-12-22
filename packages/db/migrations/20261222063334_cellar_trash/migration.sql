-- CELLAR-14: Undo for a deleted cellar brings back the same cellar, under its
-- own id. `CellarActor.delete` still hard-deletes from `cellars` (no reader
-- has to learn a `deleted_at` filter) and keeps what it held here, in the same
-- transaction. `restoreCellar` puts it back, for its creator only and for
-- `CELLAR_RESTORE_WINDOW_MS` (a day); each later delete or restore by that
-- person clears their expired rows. A deleted cellar was empty, so there are
-- no bottles to keep. The row goes with the user. Additive: a new table only.
CREATE TABLE "cellar_trash" (
	"id" uuid PRIMARY KEY,
	"name" text NOT NULL,
	"privacy" "permission_type" NOT NULL,
	"place_id" uuid,
	"co_owner_ids" uuid[] DEFAULT '{}'::uuid[] NOT NULL,
	"created_by_id" uuid NOT NULL,
	"created_at" timestamp with time zone NOT NULL,
	"deleted_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE INDEX "idx_cellar_trash_created_by_id" ON "cellar_trash" ("created_by_id");--> statement-breakpoint
CREATE INDEX "idx_cellar_trash_place_id" ON "cellar_trash" ("place_id");--> statement-breakpoint
ALTER TABLE "cellar_trash" ADD CONSTRAINT "cellar_trash_place_id_places_id_fkey" FOREIGN KEY ("place_id") REFERENCES "places"("id") ON DELETE SET NULL;--> statement-breakpoint
ALTER TABLE "cellar_trash" ADD CONSTRAINT "cellar_trash_created_by_id_user_id_fkey" FOREIGN KEY ("created_by_id") REFERENCES "user"("id") ON DELETE CASCADE;