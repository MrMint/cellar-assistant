-- Re-stamped from 20261208050533_flavour_profiles, which sorted before
-- 20261208110738_place_user_photos, so production's db:migrate refused it
-- (out of order). Same objects; every statement is guarded, so a database
-- that applied it under the old name (a dev lane) re-runs it as a no-op.
CREATE TABLE IF NOT EXISTS "item_flavour_profiles" (
	"id" serial PRIMARY KEY,
	"beer_id" uuid,
	"wine_id" uuid,
	"spirit_id" uuid,
	"coffee_id" uuid,
	"sake_id" uuid,
	"tea_id" uuid,
	"axes" jsonb NOT NULL,
	"lexicon_version" integer NOT NULL,
	"model" text NOT NULL,
	"computed_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "item_flavour_profiles_exactly_one_item" CHECK ((num_nonnulls(beer_id, wine_id, spirit_id, coffee_id, sake_id, tea_id) = 1))
);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "idx_item_flavour_profiles_beer_id" ON "item_flavour_profiles" ("beer_id");--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "idx_item_flavour_profiles_coffee_id" ON "item_flavour_profiles" ("coffee_id");--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "idx_item_flavour_profiles_sake_id" ON "item_flavour_profiles" ("sake_id");--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "idx_item_flavour_profiles_spirit_id" ON "item_flavour_profiles" ("spirit_id");--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "idx_item_flavour_profiles_tea_id" ON "item_flavour_profiles" ("tea_id");--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "idx_item_flavour_profiles_wine_id" ON "item_flavour_profiles" ("wine_id");--> statement-breakpoint
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'item_flavour_profiles_beer_id_beers_id_fkey') THEN
    ALTER TABLE "item_flavour_profiles" ADD CONSTRAINT "item_flavour_profiles_beer_id_beers_id_fkey" FOREIGN KEY ("beer_id") REFERENCES "beers"("id") ON DELETE CASCADE;
  END IF;
END
$$;--> statement-breakpoint
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'item_flavour_profiles_wine_id_wines_id_fkey') THEN
    ALTER TABLE "item_flavour_profiles" ADD CONSTRAINT "item_flavour_profiles_wine_id_wines_id_fkey" FOREIGN KEY ("wine_id") REFERENCES "wines"("id") ON DELETE CASCADE;
  END IF;
END
$$;--> statement-breakpoint
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'item_flavour_profiles_spirit_id_spirits_id_fkey') THEN
    ALTER TABLE "item_flavour_profiles" ADD CONSTRAINT "item_flavour_profiles_spirit_id_spirits_id_fkey" FOREIGN KEY ("spirit_id") REFERENCES "spirits"("id") ON DELETE CASCADE;
  END IF;
END
$$;--> statement-breakpoint
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'item_flavour_profiles_coffee_id_coffees_id_fkey') THEN
    ALTER TABLE "item_flavour_profiles" ADD CONSTRAINT "item_flavour_profiles_coffee_id_coffees_id_fkey" FOREIGN KEY ("coffee_id") REFERENCES "coffees"("id") ON DELETE CASCADE;
  END IF;
END
$$;--> statement-breakpoint
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'item_flavour_profiles_sake_id_sakes_id_fkey') THEN
    ALTER TABLE "item_flavour_profiles" ADD CONSTRAINT "item_flavour_profiles_sake_id_sakes_id_fkey" FOREIGN KEY ("sake_id") REFERENCES "sakes"("id") ON DELETE CASCADE;
  END IF;
END
$$;--> statement-breakpoint
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'item_flavour_profiles_tea_id_teas_id_fkey') THEN
    ALTER TABLE "item_flavour_profiles" ADD CONSTRAINT "item_flavour_profiles_tea_id_teas_id_fkey" FOREIGN KEY ("tea_id") REFERENCES "teas"("id") ON DELETE CASCADE;
  END IF;
END
$$;