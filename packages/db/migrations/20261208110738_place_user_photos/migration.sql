CREATE TABLE "place_user_photos" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
	"place_id" uuid NOT NULL,
	"user_id" uuid NOT NULL,
	"file_id" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE INDEX "idx_place_user_photos_place_id" ON "place_user_photos" ("place_id","created_at" DESC);--> statement-breakpoint
CREATE INDEX "idx_place_user_photos_user_id" ON "place_user_photos" ("user_id");--> statement-breakpoint
CREATE UNIQUE INDEX "unique_place_user_photos_file_id" ON "place_user_photos" ("file_id");--> statement-breakpoint
ALTER TABLE "place_user_photos" ADD CONSTRAINT "place_user_photos_place_id_places_id_fkey" FOREIGN KEY ("place_id") REFERENCES "places"("id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "place_user_photos" ADD CONSTRAINT "place_user_photos_user_id_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "user"("id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "place_user_photos" ADD CONSTRAINT "place_user_photos_file_id_files_id_fkey" FOREIGN KEY ("file_id") REFERENCES "files"("id");