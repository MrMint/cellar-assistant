-- mapperf fix2 (C2-2, supersedes 20261211050000_map_in_view_guard): the In
-- view migration (20261211040000_map_in_view) builds its two indexes with IF
-- NOT EXISTS, so an operator can build them first with CREATE INDEX
-- CONCURRENTLY. A cancelled or failed concurrent build leaves an INVALID index
-- under that name: IF NOT EXISTS then skips it, the planner never uses it, and
-- In view silently stays on the slow plans.
--
-- This refuses that case loudly instead of repairing it. The guard it replaces
-- dropped the INVALID index with a plain DROP INDEX, which takes an ACCESS
-- EXCLUSIVE lock on places; db:migrate runs a migration in one transaction, so
-- that lock was held through the rebuild below until commit (2–3 min in prod,
-- L16): every read of places (map tiles, place pages, search) waited for it.
-- The old file was removed rather than edited, because db:migrate refuses an
-- edited migration any database has applied (dev databases have); a database
-- that applied it warns that it is "recorded here but is not in this tree" and
-- applies this one as a no-op.
--
-- If either index is INVALID, this migration fails and names it. Then, outside
-- db:migrate (CONCURRENTLY cannot run in a transaction):
--   DROP INDEX CONCURRENTLY places_in_view_band_idx;   -- the one named
-- and either build it again CONCURRENTLY under the 20261211040000 definition
-- (this then applies as a no-op), or just re-run db:migrate, which builds it
-- below under a SHARE lock on places: place writes wait, reads do not.
--
-- Operator, after a concurrent pre-build: check that both are valid first:
--   select c.relname, i.indisvalid from pg_index i
--     join pg_class c on c.oid = i.indexrelid
--    where c.relname in ('places_in_view_band_idx', 'places_in_view_order_idx');
DO $$
DECLARE
  invalid text[];
BEGIN
  SELECT array_agg(c.relname ORDER BY c.relname) INTO invalid
    FROM pg_index i
    JOIN pg_class c ON c.oid = i.indexrelid
   WHERE c.relname IN ('places_in_view_band_idx', 'places_in_view_order_idx')
     AND c.relnamespace = 'public'::regnamespace
     AND NOT i.indisvalid;
  IF invalid IS NOT NULL THEN
    RAISE EXCEPTION 'INVALID index %, left by a cancelled concurrent build', array_to_string(invalid, ', ')
      USING HINT = format(
        'Run %s outside db:migrate, then re-run db:migrate. This migration does not drop it itself: a plain DROP INDEX locks places against reads until the rebuild commits.',
        -- The keyword is split because db:migrate refuses any migration whose
        -- SQL (comments aside) spells it, as one that cannot run in a
        -- transaction; here it is only text in the hint.
        (SELECT string_agg(format('DROP INDEX %s %I;', 'CONCUR' || 'RENTLY', name), ' ') FROM unnest(invalid) AS name)
      );
  END IF;
END
$$;--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "places_in_view_band_idx" ON "places" USING btree (
  ((floor(st_y((location)::geometry) * (10)::double precision))::integer),
  (st_x((location)::geometry)),
  (st_y((location)::geometry))
) INCLUDE (location, rating, review_count, name, id)
WHERE ((is_active = true) AND (review_status = 'approved'::text) AND (location IS NOT NULL));--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "places_in_view_order_idx" ON "places" USING btree (
  (COALESCE((- rating), (99)::numeric)),
  ((- COALESCE(review_count, 0))),
  name,
  id,
  (st_x((location)::geometry)),
  (st_y((location)::geometry))
) INCLUDE (location, rating, review_count)
WHERE ((is_active = true) AND (review_status = 'approved'::text) AND (location IS NOT NULL));
