-- H-1 (MAP-8): the place search names a place and finds it.
--
-- `search_places_hybrid` read its name matches in one pass with one limit and
-- no order. A phrase with a common word ("Oak Street") filled that limit with
-- every other street, and the place with that very name could be left out. The
-- names are now read in three passes (whole name, phrase inside the name,
-- misspelt), each with its own limit, and a misspelt match needs more than half
-- of the phrase's words. A phrase with no letter or digit left after folding
-- (another script) no longer matches every name through the empty compact form.
--
-- Same signature, columns, weights and indexes; no table is touched and nothing
-- is built, so there is no lock beyond the function's own row. The PR has the
-- measured time per search on 7M rows.
--
-- Down (manual): re-run search_places_hybrid from 20261222035002_fold_accents.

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
  -- Layer 1B: name matching, in three reads with a limit each, so a crowd of
  -- weaker matches never uses up the room of a better one.
  --   exact: the whole name, whatever its case, accents or punctuation.
  exact_matches AS (
    SELECT
      p.id,
      1.0::FLOAT8 AS sim_score,
      ts_rank_cd(p.search_text, tsquery_val, 32) AS rank_score
    FROM public.places p
    WHERE has_text_query
      AND length(trim(search_query)) >= 3
      AND p.is_active = true
      AND p.review_status = 'approved'
      AND (
        p.name ILIKE safe_query
        OR (compact_query <> ''
            AND regexp_replace(lower(p.name), '[^a-z0-9]', '', 'g') ILIKE compact_query)
        OR (p.name <> public.fold_accents(p.name)
            AND public.fold_accents(p.name) ILIKE safe_query)
      )
      AND (NOT has_filter OR p.primary_category = ANY(filter_categories) OR p.categories && filter_categories)
      AND (bbox IS NULL OR p.location && bbox)
      AND (min_rating IS NULL OR p.rating >= min_rating)
      AND (tier_list_ids IS NULL OR EXISTS (SELECT 1 FROM tier_list_items tli WHERE tli.place_id = p.id AND tli.tier_list_id = ANY(tier_list_ids)))
    LIMIT result_limit * 2
  ),
  --   contains: the phrase inside a longer name.
  contains_matches AS (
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
        OR (compact_query <> ''
            AND regexp_replace(lower(p.name), '[^a-z0-9]', '', 'g') ILIKE '%' || compact_query || '%')
        -- An accented name without its accents. The first half is the
        -- predicate of GIN idx_places_name_folded_trgm.
        OR (p.name <> public.fold_accents(p.name)
            AND public.fold_accents(p.name) ILIKE '%' || safe_query || '%')
      )
      AND (NOT has_filter OR p.primary_category = ANY(filter_categories) OR p.categories && filter_categories)
      AND (bbox IS NULL OR p.location && bbox)
      AND (min_rating IS NULL OR p.rating >= min_rating)
      AND (tier_list_ids IS NULL OR EXISTS (SELECT 1 FROM tier_list_items tli WHERE tli.place_id = p.id AND tli.tier_list_id = ANY(tier_list_ids)))
    LIMIT result_limit * 2
  ),
  --   fuzzy: a misspelt name (<% is word_similarity over the same indexes).
  fuzzy_candidates AS MATERIALIZED (
    SELECT
      p.id,
      public.fold_accents(p.name) AS folded_name
    FROM public.places p
    WHERE has_text_query
      AND length(trim(search_query)) >= 3
      AND p.is_active = true
      AND p.review_status = 'approved'
      AND (
        folded_query OPERATOR(public.<%) p.name
        OR (p.name <> public.fold_accents(p.name)
            AND folded_query OPERATOR(public.<%) public.fold_accents(p.name))
      )
      AND (NOT has_filter OR p.primary_category = ANY(filter_categories) OR p.categories && filter_categories)
      AND (bbox IS NULL OR p.location && bbox)
      AND (min_rating IS NULL OR p.rating >= min_rating)
      AND (tier_list_ids IS NULL OR EXISTS (SELECT 1 FROM tier_list_items tli WHERE tli.place_id = p.id AND tli.tier_list_id = ANY(tier_list_ids)))
    LIMIT result_limit * 10
  ),
  -- <% compares letters, so "Oak Street" is close to every "... Street". More
  -- than half of the phrase's words must each be in the name, spelling aside.
  fuzzy_matches AS (
    SELECT
      c.id,
      word_similarity(folded_query, c.folded_name) AS sim_score
    FROM fuzzy_candidates c
    WHERE (
      SELECT COALESCE(
        2 * count(*) FILTER (WHERE word_similarity(w.word, c.folded_name) >= 0.5) > count(*),
        false)
      FROM regexp_split_to_table(trim(folded_query), '\s+') AS w(word)
    )
  ),
  trgm_matches AS (
    SELECT
      u.id,
      MAX(u.sim_score) AS sim_score,
      MAX(u.rank_score) AS rank_score
    FROM (
      SELECT id, sim_score, rank_score FROM exact_matches
      UNION ALL
      SELECT id, sim_score, 0.0 FROM contains_matches
      UNION ALL
      SELECT id, sim_score, 0.0 FROM fuzzy_matches
    ) u
    GROUP BY u.id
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
      COALESCE(tm.rank_score, tg.rank_score, 0.0)::FLOAT8 AS raw_text_rank,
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
  -- The whole name keeps its place under the limit: its order gains the
  -- category weight, so no longer name outranks it on its kind alone. The
  -- score returned is unchanged.
  ORDER BY
    d.combined_score + CASE
      WHEN EXISTS (SELECT 1 FROM exact_matches e WHERE e.id = d.place_id)
        THEN 0.40 ELSE 0.0
    END DESC,
    p.rating DESC NULLS LAST
  LIMIT result_limit;
END;
$function$;
