-- mapperf fix2 (C2-6, F-30, FR-8): `mapBrowse` takes the kind chips, as the
-- tiles and In view do. The map's search (MapActor.browse) runs
-- search_places_adaptive_cluster, whose only category test is
-- `category_filter`'s exact primary category: no kind, and no `_restaurant`
-- rule. So:
--
-- 1. map_kind_slot(category): a primary category's slot in MAP_KINDS (food,
--    bar, beer, wine, coffee, shop, hotel; 7 the rest), the same mapping as
--    `kindSlotSql` (services/actors/src/lib/map-tiles.ts) and contracts'
--    `mapKindSlotOf`, which a test compares for every category. Generated
--    from MAP_KIND_CATEGORIES: a category added there needs a new migration
--    here, and that test fails until it has one.
-- 2. search_places_adaptive_cluster gains a last parameter, kind_slots
--    smallint[] DEFAULT NULL: a place passes when its primary category's slot
--    is one of them. NULL is no kind filter, so every existing call (ten
--    positional arguments) means what it meant. The body is
--    20261008214724_search_functions_shared_places_only's, byte for byte,
--    with one predicate added after each of its eight `category_filter`
--    tests (generated, not retyped). A new parameter is a new signature,
--    which CREATE OR REPLACE cannot give an existing function: DROP + CREATE.
--
-- Locks: none on any table. DROP and CREATE FUNCTION write pg_proc rows and
-- lock the function object only, for the migration's transaction
-- (milliseconds). No view, default, index or grant depends on the function,
-- so the DROP cascades to nothing. A call already running keeps the
-- definition it started with; a call that resolves the function while the
-- transaction is open waits for its commit, then sees the new one.
--
-- Down (manual): DROP FUNCTION public.map_kind_slot(text) and the
-- eleven-argument search_places_adaptive_cluster, then re-run its CREATE OR
-- REPLACE from 20261008214724_search_functions_shared_places_only.
CREATE FUNCTION public.map_kind_slot(category text)
 RETURNS smallint
 LANGUAGE sql
 IMMUTABLE PARALLEL SAFE
AS $function$
  SELECT (CASE
    WHEN category IN ('restaurant', 'steakhouse', 'food', 'diner', 'pizzeria', 'bistro', 'brasserie', 'deli', 'chinese_restaurant', 'french_restaurant', 'italian_restaurant', 'japanese_restaurant', 'mexican_restaurant', 'sushi_restaurant', 'thai_restaurant') THEN 0
    WHEN category IN ('bar', 'cocktail_bar', 'pub', 'lounge', 'sports_bar', 'gastropub', 'distillery', 'night_club', 'speakeasy', 'tapas_bar', 'sake_bar', 'izakaya', 'whiskey_bar') THEN 1
    WHEN category IN ('beer_bar', 'beer_garden', 'brewery', 'brewpub', 'taproom') THEN 2
    WHEN category IN ('wine_bar', 'winery', 'wine_tasting_room', 'vineyard') THEN 3
    WHEN category IN ('coffee_shop', 'cafe', 'coffee_roastery', 'coffee_roaster', 'tea_house', 'bubble_tea', 'bakery', 'espresso_bar') THEN 4
    WHEN category IN ('grocery_store', 'supermarket', 'specialty_grocery_store', 'organic_grocery_store', 'liquor_store', 'beverage_store', 'beer_wine_and_spirits', 'wine_shop', 'wine_wholesaler', 'specialty_store', 'tea_shop') THEN 5
    WHEN category IN ('hotel', 'resort') THEN 6
    WHEN category LIKE '%\_restaurant' THEN 0
    ELSE 7
  END)::smallint
$function$;--> statement-breakpoint
DROP FUNCTION public.search_places_adaptive_cluster(double precision, double precision, double precision, double precision, text[], double precision, text, uuid, integer, uuid[]);--> statement-breakpoint
CREATE FUNCTION public.search_places_adaptive_cluster(
  west_bound double precision,
  south_bound double precision,
  east_bound double precision,
  north_bound double precision,
  category_filter text[] DEFAULT NULL::text[],
  min_rating double precision DEFAULT NULL::double precision,
  visit_status_filter text DEFAULT NULL::text,
  filter_user_id uuid DEFAULT NULL::uuid,
  result_limit integer DEFAULT 500,
  tier_list_ids uuid[] DEFAULT NULL::uuid[],
  kind_slots smallint[] DEFAULT NULL::smallint[]
)
 RETURNS TABLE(
  is_cluster boolean,
  cluster_id integer,
  cluster_count integer,
  cluster_center geography(Point,4326),
  cluster_bounds geometry(Polygon,4326),
  id uuid,
  name text,
  location geography(Point,4326),
  primary_category text,
  categories text[],
  confidence numeric(3,2),
  street_address text,
  locality text,
  region text,
  postcode text,
  country_code character(2),
  phone text,
  website text,
  email text,
  hours jsonb,
  price_level integer,
  rating numeric(2,1),
  review_count integer,
  is_verified boolean,
  viewport_area_km2 double precision,
  density_per_km2 double precision,
  clustering_applied boolean
 )
 LANGUAGE plpgsql
 STABLE
AS $function$
#variable_conflict use_column
DECLARE
  viewport_area_km2_calc FLOAT;
  viewport_max_dim_km FLOAT;
  cluster_distance_meters FLOAT;
  clustering_threshold INTEGER;
  density_factor FLOAT;
  confidence_floor FLOAT;
  total_places INTEGER;
  input_limit INTEGER;
  noise_limit INTEGER;
  scale_factor FLOAT;
  bounded_count INTEGER;
  table_total_estimate FLOAT;
  bbox geometry;
  grid_cells INTEGER;
  per_cell_limit INTEGER;
BEGIN
  -- Pre-compute bounding box to avoid repeated construction
  bbox := ST_MakeEnvelope(west_bound, south_bound, east_bound, north_bound, 4326);

  -- Calculate viewport area in km²
  SELECT ST_Area(bbox::geography) / 1000000 INTO viewport_area_km2_calc;

  -- Calculate viewport max dimension (width vs height) in km
  viewport_max_dim_km := GREATEST(
    ST_Distance(
      ST_SetSRID(ST_MakePoint(west_bound, (north_bound + south_bound) / 2.0), 4326)::geography,
      ST_SetSRID(ST_MakePoint(east_bound, (north_bound + south_bound) / 2.0), 4326)::geography
    ) / 1000.0,
    ST_Distance(
      ST_SetSRID(ST_MakePoint((west_bound + east_bound) / 2.0, south_bound), 4326)::geography,
      ST_SetSRID(ST_MakePoint((west_bound + east_bound) / 2.0, north_bound), 4326)::geography
    ) / 1000.0
  );

  -- ============================================================
  -- Zoom-dependent clustering threshold
  -- At close zoom show individual markers; only cluster when zoomed out
  -- ============================================================
  clustering_threshold := CASE
    WHEN viewport_max_dim_km < 2  THEN 2147483647  -- street level: never cluster
    WHEN viewport_max_dim_km < 5  THEN 100          -- neighborhood: cluster only when dense
    ELSE 20                                          -- city+: cluster at > 20 (unchanged)
  END;

  -- ============================================================
  -- TIER LIST FAST PATH
  -- When tier_list_ids is provided, drive from tier_list_items
  -- (small set, typically 10-100 rows per tier list) instead of
  -- scanning the places table (7M rows). This allows tier list
  -- queries at any zoom level including global view.
  -- ============================================================
  IF tier_list_ids IS NOT NULL THEN

    -- User-curated items: show all regardless of confidence
    confidence_floor := 0;

    -- Tier lists are small; use result_limit directly
    input_limit := result_limit;
    noise_limit := result_limit;

    -- Count matching tier list places.
    -- Skip bounds filter at wide zoom (>10000 km dimension) to show ALL tier list places.
    -- PostGIS geography && operator breaks for envelopes spanning >180° longitude,
    -- and at continental/global zoom showing all tier list places is the right UX.
    -- At local zoom, filter by viewport bounds.
    IF visit_status_filter IS NOT NULL AND filter_user_id IS NOT NULL THEN
      SELECT count(*) INTO bounded_count FROM (
        SELECT 1
        FROM tier_list_items tli
        JOIN places p ON p.id = tli.place_id
        LEFT JOIN user_place_interactions upi
          ON p.id = upi.place_id AND upi.user_id = filter_user_id
        WHERE tli.tier_list_id = ANY(tier_list_ids)
          AND tli.place_id IS NOT NULL
          AND p.is_active = true
          AND p.review_status = 'approved'
          AND (viewport_max_dim_km > 10000 OR p.location && bbox)
          AND (category_filter IS NULL OR p.primary_category = ANY(category_filter))
          AND (kind_slots IS NULL OR public.map_kind_slot(p.primary_category) = ANY(kind_slots))
          AND (min_rating IS NULL OR p.rating >= min_rating)
          AND (visit_status_filter = 'visited' AND upi.is_visited = true
            OR visit_status_filter = 'unvisited' AND (upi.is_visited IS NULL OR upi.is_visited = false))
        LIMIT input_limit + 1
      ) sub;
    ELSE
      SELECT count(*) INTO bounded_count FROM (
        SELECT 1
        FROM tier_list_items tli
        JOIN places p ON p.id = tli.place_id
        WHERE tli.tier_list_id = ANY(tier_list_ids)
          AND tli.place_id IS NOT NULL
          AND p.is_active = true
          AND p.review_status = 'approved'
          AND (viewport_max_dim_km > 10000 OR p.location && bbox)
          AND (category_filter IS NULL OR p.primary_category = ANY(category_filter))
          AND (kind_slots IS NULL OR public.map_kind_slot(p.primary_category) = ANY(kind_slots))
          AND (min_rating IS NULL OR p.rating >= min_rating)
        LIMIT input_limit + 1
      ) sub;
    END IF;

    IF bounded_count = 0 THEN
      RETURN;
    END IF;

    -- Clustering parameters
    total_places := bounded_count;
    scale_factor := 1.0;  -- exact count, no estimation needed
    density_factor := LEAST(1.0, SQRT(bounded_count::float / GREATEST(result_limit, 1)::float));
    -- Viewport-proportional minimum instead of fixed 50m floor
    cluster_distance_meters := GREATEST(
      viewport_max_dim_km * 5,
      LEAST(500000, viewport_max_dim_km * 50 * density_factor)
    );

    IF bounded_count > clustering_threshold THEN
      -- Cluster tier list places using DBSCAN
      RETURN QUERY
      WITH filtered_places AS (
        SELECT
          p.id, p.name, p.location, p.primary_category, p.categories, p.confidence,
          p.street_address, p.locality, p.region, p.postcode, p.country_code,
          p.phone, p.website, p.email, p.hours, p.price_level, p.rating,
          p.review_count, p.is_verified,
          ST_Transform(p.location::geometry, 3857) as geom
        FROM tier_list_items tli
        JOIN places p ON p.id = tli.place_id
        LEFT JOIN user_place_interactions upi
          ON visit_status_filter IS NOT NULL
          AND filter_user_id IS NOT NULL
          AND p.id = upi.place_id
          AND upi.user_id = filter_user_id
        WHERE tli.tier_list_id = ANY(tier_list_ids)
          AND tli.place_id IS NOT NULL
          AND p.is_active = true
          AND p.review_status = 'approved'
          AND (viewport_max_dim_km > 10000 OR p.location && bbox)
          AND (category_filter IS NULL OR p.primary_category = ANY(category_filter))
          AND (kind_slots IS NULL OR public.map_kind_slot(p.primary_category) = ANY(kind_slots))
          AND (min_rating IS NULL OR p.rating >= min_rating)
          AND (visit_status_filter IS NULL OR
               (visit_status_filter = 'visited' AND upi.is_visited = true) OR
               (visit_status_filter = 'unvisited' AND (upi.is_visited IS NULL OR upi.is_visited = false)))
        ORDER BY p.confidence DESC, p.rating DESC NULLS LAST
        LIMIT input_limit
      ),
      clustered_places AS (
        SELECT
          fp.*,
          ST_ClusterDBSCAN(fp.geom, cluster_distance_meters, 2) OVER () as cluster_id_calc
        FROM filtered_places fp
      ),
      cluster_summary AS (
        SELECT
          cluster_id_calc,
          COUNT(*) as place_count,
          ST_Transform(ST_Centroid(ST_Collect(geom)), 4326)::geography(point,4326) as center_point,
          ST_Transform(
            ST_Buffer(ST_ConvexHull(ST_Collect(geom)), GREATEST(cluster_distance_meters * 0.1, 100)),
            4326
          )::geometry(polygon,4326) as bounds,
          AVG(confidence)::numeric(3,2) as avg_confidence,
          AVG(rating)::numeric(2,1) as avg_rating
        FROM clustered_places
        WHERE cluster_id_calc IS NOT NULL
        GROUP BY cluster_id_calc
        HAVING COUNT(*) >= 2
      ),
      single_places AS (
        SELECT cp.* FROM clustered_places cp
        WHERE cp.cluster_id_calc IS NULL
        ORDER BY cp.confidence DESC, cp.rating DESC NULLS LAST
        LIMIT noise_limit
      )
      -- Return clusters
      SELECT
        true::boolean,
        cs.cluster_id_calc::integer,
        ROUND(cs.place_count * scale_factor)::integer,
        cs.center_point::geography(point,4326),
        cs.bounds::geometry(polygon,4326),
        gen_random_uuid(),
        ('🏪 ' || ROUND(cs.place_count * scale_factor) || ' places')::text,
        cs.center_point::geography(point,4326),
        'cluster'::text,
        ARRAY['cluster']::text[],
        cs.avg_confidence,
        NULL::text, NULL::text, NULL::text, NULL::text, NULL::char(2),
        NULL::text, NULL::text, NULL::text, NULL::jsonb, NULL::integer,
        cs.avg_rating, 0::integer, false::boolean,
        viewport_area_km2_calc,
        ROUND(cs.place_count * scale_factor)::float / GREATEST(viewport_area_km2_calc, 1.0),
        true::boolean
      FROM cluster_summary cs

      UNION ALL

      -- Return unclustered places
      SELECT
        false::boolean,
        NULL::integer, NULL::integer,
        NULL::geography(point,4326), NULL::geometry(polygon,4326),
        sp.id, sp.name, sp.location::geography(point,4326),
        sp.primary_category, sp.categories, sp.confidence,
        sp.street_address, sp.locality, sp.region, sp.postcode, sp.country_code,
        sp.phone, sp.website, sp.email, sp.hours, sp.price_level, sp.rating,
        sp.review_count, sp.is_verified,
        viewport_area_km2_calc,
        total_places::float / GREATEST(viewport_area_km2_calc, 1.0),
        true::boolean
      FROM single_places sp;

    ELSE
      -- Return individual places (no clustering needed)
      RETURN QUERY
      SELECT
        false::boolean,
        NULL::integer, NULL::integer,
        NULL::geography(point,4326), NULL::geometry(polygon,4326),
        p.id, p.name, p.location::geography(point,4326),
        p.primary_category, p.categories, p.confidence,
        p.street_address, p.locality, p.region, p.postcode, p.country_code,
        p.phone, p.website, p.email, p.hours, p.price_level, p.rating,
        p.review_count, p.is_verified,
        viewport_area_km2_calc,
        total_places::float / GREATEST(viewport_area_km2_calc, 1.0),
        false::boolean
      FROM tier_list_items tli
      JOIN places p ON p.id = tli.place_id
      LEFT JOIN user_place_interactions upi
        ON visit_status_filter IS NOT NULL
        AND filter_user_id IS NOT NULL
        AND p.id = upi.place_id
        AND upi.user_id = filter_user_id
      WHERE tli.tier_list_id = ANY(tier_list_ids)
        AND tli.place_id IS NOT NULL
        AND p.is_active = true
        AND p.review_status = 'approved'
        AND (viewport_max_dim_km > 10000 OR p.location && bbox)
        AND (category_filter IS NULL OR p.primary_category = ANY(category_filter))
        AND (kind_slots IS NULL OR public.map_kind_slot(p.primary_category) = ANY(kind_slots))
        AND (min_rating IS NULL OR p.rating >= min_rating)
        AND (visit_status_filter IS NULL OR
             (visit_status_filter = 'visited' AND upi.is_visited = true) OR
             (visit_status_filter = 'unvisited' AND (upi.is_visited IS NULL OR upi.is_visited = false)))
      ORDER BY p.confidence DESC, p.rating DESC NULLS LAST
      LIMIT result_limit;
    END IF;

    RETURN;  -- Don't fall through to the non-tier-list code path
  END IF;

  -- ============================================================
  -- STANDARD PATH (no tier list filter)
  -- ============================================================

  -- Skip query entirely at world-view zoom (viewport > 50M km²)
  IF viewport_area_km2_calc > 50000000 THEN
    RETURN;
  END IF;

  -- ============================================================
  -- Progressive confidence floor when filtering by category
  -- ============================================================
  IF category_filter IS NOT NULL THEN
    confidence_floor := GREATEST(0.5, LEAST(0.9,
      0.5 + 0.4 * LEAST(1.0, viewport_area_km2_calc / 100.0)
    ));
  ELSE
    confidence_floor := 0.5;
  END IF;

  -- Input limit scales with viewport but stays manageable
  input_limit := CASE
    WHEN viewport_area_km2_calc > 1000000 THEN result_limit           -- 500 at continent
    WHEN viewport_area_km2_calc > 100000  THEN result_limit * 2       -- 1000 at multi-state
    WHEN viewport_area_km2_calc > 10000   THEN result_limit * 3       -- 1500 at state
    ELSE result_limit * 2                                              -- 1000 at local
  END;

  -- Cap on unclustered/noise points returned
  noise_limit := CASE
    WHEN viewport_area_km2_calc > 100000 THEN 50
    WHEN viewport_area_km2_calc > 10000  THEN 100
    ELSE result_limit
  END;

  -- ============================================================
  -- For small viewports (< 50 km²) skip the count pre-query.
  -- There are few enough rows that clustering math is cheap and
  -- the count scan is wasted I/O.
  -- ============================================================
  IF viewport_area_km2_calc < 50 THEN
    bounded_count := input_limit;
  ELSIF visit_status_filter IS NOT NULL AND filter_user_id IS NOT NULL THEN
    SELECT count(*) INTO bounded_count FROM (
      SELECT 1 FROM places p
      LEFT JOIN user_place_interactions upi ON (p.id = upi.place_id AND upi.user_id = filter_user_id)
      WHERE p.location && bbox
        AND p.is_active = true
        AND p.review_status = 'approved'
        AND p.confidence >= confidence_floor
        AND (category_filter IS NULL OR p.primary_category = ANY(category_filter))
        AND (kind_slots IS NULL OR public.map_kind_slot(p.primary_category) = ANY(kind_slots))
        AND (min_rating IS NULL OR p.rating >= min_rating)
        AND (visit_status_filter = 'visited' AND upi.is_visited = true
          OR visit_status_filter = 'unvisited' AND (upi.is_visited IS NULL OR upi.is_visited = false))
      LIMIT input_limit + 1
    ) sub;
  ELSE
    SELECT count(*) INTO bounded_count FROM (
      SELECT 1 FROM places p
      WHERE p.location && bbox
        AND p.is_active = true
        AND p.review_status = 'approved'
        AND p.confidence >= confidence_floor
        AND (category_filter IS NULL OR p.primary_category = ANY(category_filter))
        AND (kind_slots IS NULL OR public.map_kind_slot(p.primary_category) = ANY(kind_slots))
        AND (min_rating IS NULL OR p.rating >= min_rating)
      LIMIT input_limit + 1
    ) sub;
  END IF;

  -- ============================================================
  -- Estimate total from table stats when over limit
  -- ============================================================
  IF bounded_count > input_limit THEN
    SELECT reltuples INTO table_total_estimate
    FROM pg_class WHERE relname = 'places';

    total_places := GREATEST(
      bounded_count,
      (table_total_estimate * LEAST(1.0, viewport_area_km2_calc / 150000000.0))::integer
    );
  ELSE
    total_places := bounded_count;
  END IF;

  -- Scale factor to estimate true cluster counts from sampled data
  scale_factor := GREATEST(1.0, total_places::float / GREATEST(input_limit, 1)::float);

  -- ============================================================
  -- Density-aware cluster distance using max dimension
  -- Viewport-proportional minimum instead of fixed 50m floor
  -- ============================================================
  density_factor := LEAST(1.0, SQRT(bounded_count::float / GREATEST(result_limit, 1)::float));
  cluster_distance_meters := GREATEST(
    viewport_max_dim_km * 5,
    LEAST(500000, viewport_max_dim_km * 50 * density_factor)
  );

  -- Cluster only when exceeding zoom-dependent threshold
  IF bounded_count > clustering_threshold THEN

    -- Calculate grid dimensions for large viewports
    grid_cells := CASE
      WHEN viewport_area_km2_calc > 100000 THEN 5  -- 5x5 = 25 cells
      ELSE 1                                        -- No grid (single cell = standard query)
    END;
    per_cell_limit := CASE
      WHEN grid_cells > 1 THEN GREATEST(4, input_limit / (grid_cells * grid_cells))
      ELSE input_limit
    END;

    RETURN QUERY
    WITH filtered_places AS (
      SELECT
        p.id, p.name, p.location, p.primary_category, p.categories, p.confidence,
        p.street_address, p.locality, p.region, p.postcode, p.country_code,
        p.phone, p.website, p.email, p.hours, p.price_level, p.rating,
        p.review_count, p.is_verified,
        ST_Transform(p.location::geometry, 3857) as geom
      FROM generate_series(0, grid_cells - 1) gx
      CROSS JOIN generate_series(0, grid_cells - 1) gy
      CROSS JOIN LATERAL (
        SELECT
          p2.id, p2.name, p2.location, p2.primary_category, p2.categories, p2.confidence,
          p2.street_address, p2.locality, p2.region, p2.postcode, p2.country_code,
          p2.phone, p2.website, p2.email, p2.hours, p2.price_level, p2.rating,
          p2.review_count, p2.is_verified
        FROM places p2
        LEFT JOIN user_place_interactions upi
          ON visit_status_filter IS NOT NULL
          AND filter_user_id IS NOT NULL
          AND p2.id = upi.place_id
          AND upi.user_id = filter_user_id
        WHERE p2.location && ST_MakeEnvelope(
          west_bound  + (east_bound - west_bound) * gx::float / grid_cells,
          south_bound + (north_bound - south_bound) * gy::float / grid_cells,
          west_bound  + (east_bound - west_bound) * (gx + 1)::float / grid_cells,
          south_bound + (north_bound - south_bound) * (gy + 1)::float / grid_cells,
          4326
        )
          AND p2.is_active = true
          AND p2.review_status = 'approved'
          AND p2.confidence >= confidence_floor
          AND (category_filter IS NULL OR p2.primary_category = ANY(category_filter))
          AND (kind_slots IS NULL OR public.map_kind_slot(p2.primary_category) = ANY(kind_slots))
          AND (min_rating IS NULL OR p2.rating >= min_rating)
          AND (visit_status_filter IS NULL OR
               (visit_status_filter = 'visited' AND upi.is_visited = true) OR
               (visit_status_filter = 'unvisited' AND (upi.is_visited IS NULL OR upi.is_visited = false)))
        ORDER BY
          CASE WHEN grid_cells = 1 THEN p2.confidence ELSE NULL END DESC,
          CASE WHEN grid_cells = 1 THEN p2.rating ELSE NULL END DESC NULLS LAST
        LIMIT per_cell_limit
      ) p
    ),
    clustered_places AS (
      SELECT
        fp.*,
        ST_ClusterDBSCAN(fp.geom, cluster_distance_meters, 2) OVER () as cluster_id_calc
      FROM filtered_places fp
    ),
    cluster_summary AS (
      SELECT
        cluster_id_calc,
        COUNT(*) as place_count,
        ST_Transform(ST_Centroid(ST_Collect(geom)), 4326)::geography(point,4326) as center_point,
        ST_Transform(
          ST_Buffer(ST_ConvexHull(ST_Collect(geom)), GREATEST(cluster_distance_meters * 0.1, 100)),
          4326
        )::geometry(polygon,4326) as bounds,
        AVG(confidence)::numeric(3,2) as avg_confidence,
        AVG(rating)::numeric(2,1) as avg_rating
      FROM clustered_places
      WHERE cluster_id_calc IS NOT NULL
      GROUP BY cluster_id_calc
      HAVING COUNT(*) >= 2
    ),
    single_places AS (
      SELECT cp.* FROM clustered_places cp
      WHERE cp.cluster_id_calc IS NULL
      ORDER BY cp.confidence DESC, cp.rating DESC NULLS LAST
      LIMIT noise_limit
    )
    -- Return clusters with estimated true counts
    SELECT
      true::boolean,
      cs.cluster_id_calc::integer,
      ROUND(cs.place_count * scale_factor)::integer,
      cs.center_point::geography(point,4326),
      cs.bounds::geometry(polygon,4326),
      gen_random_uuid(),
      ('🏪 ' || ROUND(cs.place_count * scale_factor) || ' places')::text,
      cs.center_point::geography(point,4326),
      'cluster'::text,
      ARRAY['cluster']::text[],
      cs.avg_confidence,
      NULL::text, NULL::text, NULL::text, NULL::text, NULL::char(2),
      NULL::text, NULL::text, NULL::text, NULL::jsonb, NULL::integer,
      cs.avg_rating, 0::integer, false::boolean,
      viewport_area_km2_calc,
      ROUND(cs.place_count * scale_factor)::float / GREATEST(viewport_area_km2_calc, 1.0),
      true::boolean
    FROM cluster_summary cs

    UNION ALL

    SELECT
      false::boolean,
      NULL::integer, NULL::integer,
      NULL::geography(point,4326), NULL::geometry(polygon,4326),
      sp.id, sp.name, sp.location::geography(point,4326),
      sp.primary_category, sp.categories, sp.confidence,
      sp.street_address, sp.locality, sp.region, sp.postcode, sp.country_code,
      sp.phone, sp.website, sp.email, sp.hours, sp.price_level, sp.rating,
      sp.review_count, sp.is_verified,
      viewport_area_km2_calc,
      total_places::float / GREATEST(viewport_area_km2_calc, 1.0),
      true::boolean
    FROM single_places sp;

  ELSE
    -- Return individual places when count is low or zoom is close
    RETURN QUERY
    SELECT
      false::boolean,
      NULL::integer, NULL::integer,
      NULL::geography(point,4326), NULL::geometry(polygon,4326),
      p.id, p.name, p.location::geography(point,4326),
      p.primary_category, p.categories, p.confidence,
      p.street_address, p.locality, p.region, p.postcode, p.country_code,
      p.phone, p.website, p.email, p.hours, p.price_level, p.rating,
      p.review_count, p.is_verified,
      viewport_area_km2_calc, total_places::float / GREATEST(viewport_area_km2_calc, 1.0),
      false::boolean
    FROM places p
    LEFT JOIN user_place_interactions upi
      ON visit_status_filter IS NOT NULL
      AND filter_user_id IS NOT NULL
      AND p.id = upi.place_id
      AND upi.user_id = filter_user_id
    WHERE p.location && bbox
      AND p.is_active = true
      AND p.review_status = 'approved'
      AND p.confidence >= confidence_floor
      AND (category_filter IS NULL OR p.primary_category = ANY(category_filter))
      AND (kind_slots IS NULL OR public.map_kind_slot(p.primary_category) = ANY(kind_slots))
      AND (min_rating IS NULL OR p.rating >= min_rating)
      AND (visit_status_filter IS NULL OR
           (visit_status_filter = 'visited' AND upi.is_visited = true) OR
           (visit_status_filter = 'unvisited' AND (upi.is_visited IS NULL OR upi.is_visited = false)))
    ORDER BY p.confidence DESC, p.rating DESC NULLS LAST
    LIMIT result_limit;
  END IF;

END;
$function$;
