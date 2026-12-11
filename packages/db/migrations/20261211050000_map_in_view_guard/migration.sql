-- mapperf fix (C-3, F-13): the In view migration (20261211040000_map_in_view)
-- builds its two indexes with IF NOT EXISTS, so an operator can build them
-- first with CREATE INDEX CONCURRENTLY. A cancelled or failed concurrent
-- build leaves an INVALID index under that name: IF NOT EXISTS then skips it,
-- the planner never uses it, and In view silently stays on the slow plans.
--
-- So drop either index while it is INVALID (pg_index.indisvalid false), then
-- build what is missing. A valid index, the usual case, is left alone and
-- this applies as a no-op. A rebuild here runs inside db:migrate's
-- transaction, with the SHARE lock on places the 20261211040000 header
-- measures (place writes wait, reads do not).
--
-- Operator, after a concurrent pre-build: check that both are valid before
-- deploying, or this migration rebuilds them under the lock:
--   select c.relname, i.indisvalid from pg_index i
--     join pg_class c on c.oid = i.indexrelid
--    where c.relname in ('places_in_view_band_idx', 'places_in_view_order_idx');
DO $$
DECLARE
  idx text;
BEGIN
  FOREACH idx IN ARRAY ARRAY['places_in_view_band_idx', 'places_in_view_order_idx']
  LOOP
    IF EXISTS (
      SELECT 1 FROM pg_index
       WHERE indexrelid = to_regclass(quote_ident(idx))
         AND NOT indisvalid
    ) THEN
      RAISE NOTICE 'dropping INVALID index %', idx;
      EXECUTE format('DROP INDEX %I', idx);
    END IF;
  END LOOP;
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
