-- mapperf (P3, L10, spec-gap 15): two partial indexes on the shared places
-- (`map_points`' own predicate) for the map's "In view"
-- (services/actors/src/lib/map-in-view.ts). Both are index-only for what they
-- serve. INCLUDE is written here by hand because Drizzle cannot declare it:
-- tables.ts declares the key expressions and the predicate, and the snapshot
-- carries those.
--
-- places_in_view_band_idx: (floor(lat * 10), lng, lat). A box is an IN-list of
-- 0.1° latitude bands, each a lng range, so the capped count (L10: 10,001 at
-- most) and a box of up to 10,000 places are read from the index alone. The
-- gist count fetched each place's heap page instead: 0.1–3 s for a dense box
-- with a cold cache, at prod scale.
--
-- places_in_view_order_idx: the list's order (rating best first, no rating
-- last; more ratings first; name; id) as expressions, so a box past the cap is
-- read in order and stops after a page, and a cursor's key is the scan's start.
-- lng and lat trail the key (id is unique, so they never change the order) so
-- the box test reads them from the index rather than from each entry's
-- geography: half the time per entry (Osaka 1.07°, 109k entries: 25–50 ms).
--
-- At prod scale (7.17M places, 2026-12-10, a dev stack at load 20-30) they
-- take 935 MB and 1,002 MB. db:migrate applies each migration in one
-- transaction, so neither can be built concurrently here: each build holds a
-- SHARE lock on places, blocking place writes (not reads) until the
-- transaction commits. Measured with maintenance_work_mem 64 MB: 2 min 27 s
-- for the band index in a transaction; about 1 min each at 1 GB. Production
-- sets 256 MB. IF NOT EXISTS, so an operator can build both first, outside
-- db:migrate and without the lock, under these names and definitions, and this
-- then applies as a no-op.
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
