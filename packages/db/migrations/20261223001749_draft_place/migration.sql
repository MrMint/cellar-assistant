-- qa2 PR 2: a draft keeps the place it was photographed at and when. Its own
-- migration, so `cellar_items` is not locked while this index is built. Both
-- columns are null on every row, so the index build and the foreign key's
-- check are one short scan each of `item_onboardings`. Additive.
ALTER TABLE "item_onboardings" ADD COLUMN "place_id" uuid;--> statement-breakpoint
ALTER TABLE "item_onboardings" ADD COLUMN "photo_taken_at" timestamp with time zone;--> statement-breakpoint
CREATE INDEX "idx_item_onboardings_place_id" ON "item_onboardings" ("place_id");--> statement-breakpoint
ALTER TABLE "item_onboardings" ADD CONSTRAINT "item_onboardings_place_id_places_id_fkey" FOREIGN KEY ("place_id") REFERENCES "places"("id") ON DELETE SET NULL;
