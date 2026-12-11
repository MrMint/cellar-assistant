ALTER TABLE "cellars" ADD COLUMN "place_id" uuid;--> statement-breakpoint
ALTER TABLE "item_onboardings" ADD COLUMN "reopen_count" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
CREATE INDEX "idx_cellars_place_id" ON "cellars" ("place_id") WHERE (place_id IS NOT NULL);--> statement-breakpoint
ALTER TABLE "cellars" ADD CONSTRAINT "cellars_place_id_places_id_fkey" FOREIGN KEY ("place_id") REFERENCES "places"("id") ON DELETE SET NULL ON UPDATE RESTRICT;