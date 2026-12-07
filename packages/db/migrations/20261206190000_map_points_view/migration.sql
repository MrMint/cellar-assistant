-- phase 5A mapbe (J-10a, MC-tiles, ruling L18): `map_points`, the one set of
-- places the map draws for everybody.
--
-- Hand-written lane: a view, which tables.ts does not declare (drizzle-kit
-- would otherwise try to own it), so the snapshot carries no deltas.
--
-- The view holds the **shared** places only: active, `approved` (X27 / D28),
-- with a location. It takes no viewer, exactly like the three search functions
-- (`20261008214724_search_functions_shared_places_only`): the viewer's own
-- unshared places, their bands, the tier-list and visit filters all join in
-- the tile query in `services/actors/src/lib/map-tiles.ts`, where the viewer id
-- comes from `ctx` and never from an argument a caller could steer.
--
-- Columns are what a map point draws and nothing else:
--   kind          `primary_category`, the pin's glyph;
--   categories    the whole array, for the category filter;
--   rating, rating_count  the score and how many ratings it stands on;
--   photo_id      the first mirrored Google photo (lowest display_order with
--                 stored bytes), as a FileActor id;
--   created_by    so the tile can mark the viewer's own places (`mine`).
--
-- No confidence floor, unlike search_places_adaptive_cluster's standard path:
-- that floor, and its sampled-then-scaled cluster counts, are why the old
-- map's bubbles did not add up to the places they stood for (DSB-14, DSB-3).
-- A tile counts every point it holds.
--
-- A plain (not materialized) view: Postgres flattens it into the tile query,
-- so the `location` predicate reaches `idx_places_location` and the photo
-- subquery is evaluated only for the rows a caller keeps.
--
-- Down (manual): DROP VIEW public.map_points;
CREATE OR REPLACE VIEW public.map_points AS
SELECT
  p.id,
  p.name,
  p.location,
  p.primary_category AS kind,
  p.categories,
  p.rating,
  coalesce(p.review_count, 0)::int AS rating_count,
  (
    SELECT pgp.storage_file_id
    FROM public.place_google_photos pgp
    WHERE pgp.place_id = p.id AND pgp.storage_file_id IS NOT NULL
    ORDER BY pgp.display_order ASC, pgp.created_at ASC
    LIMIT 1
  ) AS photo_id,
  p.created_by
FROM public.places p
WHERE p.is_active = true
  AND p.review_status = 'approved'
  AND p.location IS NOT NULL;
