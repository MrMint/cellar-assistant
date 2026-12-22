-- HOME-1: a search typed without accents finds the accented name, and the
-- other way round ("chateau" and "château" give the same results).
--
-- 1. `fold_accents(text)`: the text without its accents, case kept (pg_trgm and
--    ILIKE already ignore case). Letters Unicode does not decompose are written
--    out (AE, OE, ss, O, L, D, i). Plain SQL rather than the `unaccent`
--    extension: nothing to install, and `unaccent()` is only STABLE, so an
--    index could not use it. `foldText` in services/actors/src/lib/
--    cellar-search.ts is the same rule in TypeScript.
-- 2. `idx_places_name_folded_trgm`: a trigram index over the folded name, of
--    only the places whose name has an accent. `places` holds 7M rows; the
--    other names are already served by idx_places_name_trgm.
-- 3. `search_places_hybrid` folds the phrase and also looks in that index. The
--    rest of the body is 20261008214724_search_functions_shared_places_only's,
--    byte for byte.
--
-- Locks: CREATE INDEX takes SHARE on `places`, so writes to places wait while
-- it builds and reads carry on. The PR has the measured time.
--
-- Down (manual): re-run search_places_hybrid from 20261008214724, then
-- DROP INDEX idx_places_name_folded_trgm; DROP FUNCTION fold_accents(text).

CREATE FUNCTION public.fold_accents(value text)
 RETURNS text
 LANGUAGE sql
 IMMUTABLE STRICT PARALLEL SAFE
AS $function$
  SELECT CASE
    WHEN octet_length(value) = char_length(value) THEN value
    ELSE normalize(regexp_replace(normalize(
      replace(replace(replace(replace(replace(
        translate(value, 'ØøŁłĐđı', 'OoLlDdi'),
        'Æ', 'AE'), 'æ', 'ae'), 'Œ', 'OE'), 'œ', 'oe'), 'ß', 'ss'),
      NFD), '[\u0300-\u036f]', '', 'g'), NFC)
  END
$function$;
--> statement-breakpoint
CREATE INDEX "idx_places_name_folded_trgm" ON "places" USING gin (public.fold_accents(name) gin_trgm_ops) WHERE name <> public.fold_accents(name);
--> statement-breakpoint
CREATE OR REPLACE FUNCTION public.search_places_hybrid(
  search_query text,
  matched_categories text[] DEFAULT NULL::text[],
  category_scores double precision[] DEFAULT NULL::double precision[],
  west_bound double precision DEFAULT NULL::double precision,
  south_bound double precision DEFAULT NULL::double precision,
  east_bound double precision DEFAULT NULL::double precision,
  north_bound double precision DEFAULT NULL::double precision,
  min_rating double precision DEFAULT NULL::double precision,
  result_limit integer DEFAULT 50,
  tier_list_ids uuid[] DEFAULT NULL::uuid[],
  filter_categories text[] DEFAULT NULL::text[]
)
 RETURNS TABLE(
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
  text_rank double precision,
  trigram_similarity double precision,
  category_score double precision,
  combined_score double precision
 )
 LANGUAGE plpgsql
 STABLE
AS $function$
#variable_conflict use_column
DECLARE
  tsquery_val TSQUERY;
  has_categories BOOLEAN;
  has_text_query BOOLEAN;
  has_filter BOOLEAN;
  bbox geometry;
  folded_query TEXT;
  safe_query TEXT;
  compact_query TEXT;
BEGIN
  has_categories := matched_categories IS NOT NULL AND array_length(matched_categories, 1) > 0;
  has_text_query := search_query IS NOT NULL AND length(trim(search_query)) > 0;
  has_filter := filter_categories IS NOT NULL AND array_length(filter_categories, 1) > 0;

  IF has_text_query THEN
    -- The phrase without accents. Both spellings are looked for in the text.
    folded_query := public.fold_accents(search_query);
    tsquery_val := websearch_to_tsquery('simple', search_query)
                   || websearch_to_tsquery('simple', folded_query);
    -- Escape LIKE wildcards for safe ILIKE usage in trgm_matches
    safe_query := replace(replace(replace(folded_query, '\', '\\'), '%', '\%'), '_', '\_');
    -- Normalized version for compact name matching (strip all non-alphanumeric)
    compact_query := regexp_replace(lower(folded_query), '[^a-z0-9]', '', 'g');
  END IF;

  -- Pre-compute bounding box once (used by && operator below)
  IF west_bound IS NOT NULL AND south_bound IS NOT NULL
     AND east_bound IS NOT NULL AND north_bound IS NOT NULL THEN
    bbox := ST_MakeEnvelope(west_bound, south_bound, east_bound, north_bound, 4326);
  END IF;

  RETURN QUERY
  WITH
  -- Index-first strategy: each match layer queries the places table directly
  -- so PostgreSQL can leverage GIN indexes for text/trigram/category lookups.

  -- Layer 1A: Full-text search — uses GIN index idx_places_search_text.
  text_matches AS (
    SELECT
      p.id,
      ts_rank_cd(p.search_text, tsquery_val, 32) AS rank_score
    FROM public.places p
    WHERE has_text_query
      AND p.is_active = true
      AND p.review_status = 'approved'
      AND p.search_text @@ tsquery_val
      AND (NOT has_filter OR p.primary_category = ANY(filter_categories) OR p.categories && filter_categories)
      AND (bbox IS NULL OR p.location && bbox)
      AND (min_rating IS NULL OR p.rating >= min_rating)
      AND (tier_list_ids IS NULL OR EXISTS (SELECT 1 FROM tier_list_items tli WHERE tli.place_id = p.id AND tli.tier_list_id = ANY(tier_list_ids)))
    LIMIT result_limit * 3
  ),
  -- Layer 1B: Fuzzy name matching — four candidate generation paths merged
  -- via BitmapOr. No ORDER BY: allows early termination via LIMIT.
  --   a) ILIKE on name — exact substring (GIN idx_places_name_trgm)
  --   b) ILIKE on space-stripped name — missing spaces (GIN idx_places_name_compact_trgm)
  --   c) <% word_similarity — character-level typos (GIN idx_places_name_trgm)
  trgm_matches AS (
    SELECT
      p.id,
      word_similarity(folded_query, public.fold_accents(p.name)) AS sim_score
    FROM public.places p
    WHERE has_text_query
      AND length(trim(search_query)) >= 3
      AND p.is_active = true
      AND p.review_status = 'approved'
      AND (
        p.name ILIKE '%' || safe_query || '%'
        OR regexp_replace(lower(p.name), '[^a-z0-9]', '', 'g') ILIKE '%' || compact_query || '%'
        OR folded_query OPERATOR(public.<%) p.name
        -- d) the same two over an accented name without its accents. The first
        --    half is the predicate of GIN idx_places_name_folded_trgm.
        OR (p.name <> public.fold_accents(p.name)
            AND public.fold_accents(p.name) ILIKE '%' || safe_query || '%')
        OR (p.name <> public.fold_accents(p.name)
            AND folded_query OPERATOR(public.<%) public.fold_accents(p.name))
      )
      AND (NOT has_filter OR p.primary_category = ANY(filter_categories) OR p.categories && filter_categories)
      AND (bbox IS NULL OR p.location && bbox)
      AND (min_rating IS NULL OR p.rating >= min_rating)
      AND (tier_list_ids IS NULL OR EXISTS (SELECT 1 FROM tier_list_items tli WHERE tli.place_id = p.id AND tli.tier_list_id = ANY(tier_list_ids)))
    LIMIT result_limit * 2
  ),
  -- Layer 2: Category matching — uses GIN index idx_places_categories
  category_matches AS (
    SELECT
      p.id,
      LEAST(1.0, scores.cat_score * CASE
        WHEN p.primary_category = ANY(matched_categories) THEN 1.15
        ELSE 1.0
      END) AS cat_score
    FROM public.places p
    CROSS JOIN LATERAL (
      SELECT COALESCE(MAX(
        CASE
          WHEN category_scores IS NOT NULL AND array_position(matched_categories, cat) IS NOT NULL
          THEN category_scores[array_position(matched_categories, cat)]
          ELSE 0.5
        END
      ), 0) AS cat_score
      FROM unnest(p.categories) AS cat
      WHERE cat = ANY(matched_categories)
    ) scores
    WHERE has_categories
      AND p.is_active = true
      AND p.review_status = 'approved'
      AND (p.primary_category = ANY(matched_categories) OR p.categories && matched_categories)
      AND (NOT has_filter OR p.primary_category = ANY(filter_categories) OR p.categories && filter_categories)
      AND (bbox IS NULL OR p.location && bbox)
      AND (min_rating IS NULL OR p.rating >= min_rating)
      AND (tier_list_ids IS NULL OR EXISTS (SELECT 1 FROM tier_list_items tli WHERE tli.place_id = p.id AND tli.tier_list_id = ANY(tier_list_ids)))
    LIMIT result_limit * 3
  ),
  -- Merge all match layers (raw scores)
  merged AS (
    SELECT
      COALESCE(tm.id, tg.id, cm.id) AS place_id,
      COALESCE(tm.rank_score, 0.0)::FLOAT8 AS raw_text_rank,
      COALESCE(tg.sim_score, 0.0)::FLOAT8 AS trigram_similarity,
      COALESCE(cm.cat_score, 0.0)::FLOAT8 AS category_score
    FROM text_matches tm
    FULL OUTER JOIN trgm_matches tg ON tm.id = tg.id
    FULL OUTER JOIN category_matches cm ON COALESCE(tm.id, tg.id) = cm.id
  ),
  -- Category enrichment: text/trgm matched places may not appear in the
  -- LIMIT-constrained category_matches (e.g., 1.37M coffee shops but only
  -- 150 picked). For the small text/trgm set, look up actual category scores
  -- via primary key — just a handful of index lookups.
  category_enrich AS (
    SELECT
      m.place_id,
      LEAST(1.0, scores.cat_score * CASE
        WHEN p.primary_category = ANY(matched_categories) THEN 1.15
        ELSE 1.0
      END) AS cat_score
    FROM merged m
    JOIN public.places p ON p.id = m.place_id
    CROSS JOIN LATERAL (
      SELECT COALESCE(MAX(
        CASE
          WHEN category_scores IS NOT NULL AND array_position(matched_categories, cat) IS NOT NULL
          THEN category_scores[array_position(matched_categories, cat)]
          ELSE 0.5
        END
      ), 0) AS cat_score
      FROM unnest(p.categories) AS cat
      WHERE cat = ANY(matched_categories)
    ) scores
    WHERE has_categories
      AND m.category_score = 0.0
      AND (m.raw_text_rank > 0 OR m.trigram_similarity > 0)
  ),
  -- Compute max text_rank for normalization (avoids window functions which
  -- trigger a paradedb schema resolution issue in PL/pgSQL on some configs)
  max_text AS (
    SELECT GREATEST(MAX(raw_text_rank), 0.001) AS val FROM merged
  ),
  -- Normalize text_rank and compute combined score with name boost
  scored AS (
    SELECT
      m.place_id,
      -- Normalize text_rank to 0-1 within the result set.
      -- ts_rank_cd() returns ~0.001-0.15 raw; without normalization its
      -- 35% weight contributes almost nothing vs 0-1 trigram/category scores.
      (m.raw_text_rank / mt.val)::FLOAT8 AS text_rank,
      m.trigram_similarity,
      GREATEST(m.category_score, COALESCE(ce.cat_score, 0.0))::FLOAT8 AS category_score,
      (
        -- Base scoring with normalized text rank
        (m.raw_text_rank / mt.val) * 0.35 +
        m.trigram_similarity * 0.25 +
        GREATEST(m.category_score, COALESCE(ce.cat_score, 0.0)) * 0.40 +
        -- Name match boost: quadratic bonus for strong name similarity.
        -- Ensures specific place searches surface the correct place at the
        -- top, while generic queries remain category-dominant.
        CASE
          WHEN m.trigram_similarity >= 0.5
            THEN POWER(m.trigram_similarity, 2) * 0.5
          ELSE 0.0
        END
      )::FLOAT8 AS combined_score
    FROM merged m
    CROSS JOIN max_text mt
    LEFT JOIN category_enrich ce ON m.place_id = ce.place_id
  ),
  deduped AS (
    SELECT DISTINCT ON (place_id)
      place_id, text_rank, trigram_similarity, category_score, combined_score
    FROM scored
    ORDER BY place_id, combined_score DESC
  )
  -- Final join back to full places table (only for the small result set)
  SELECT
    p.id, p.name, p.location,
    p.primary_category, p.categories, p.confidence,
    p.street_address, p.locality, p.region, p.postcode, p.country_code,
    p.phone, p.website, p.email, p.hours, p.price_level, p.rating,
    p.review_count, p.is_verified,
    d.text_rank, d.trigram_similarity, d.category_score, d.combined_score
  FROM deduped d
  JOIN public.places p ON p.id = d.place_id
  WHERE d.combined_score > 0
  ORDER BY d.combined_score DESC, p.rating DESC NULLS LAST
  LIMIT result_limit;
END;
$function$;
