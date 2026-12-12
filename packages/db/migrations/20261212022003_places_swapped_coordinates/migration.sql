-- Places stored with latitude and longitude swapped: put them back, and touch
-- nothing else.
--
-- Found by the map performance walk at production scale (7.17M places): map
-- clusters over open ocean, named for an Erie, PA hotel stored at lat -80.
-- Measured on the 2026-12-10 production dump: 772 places stated `US` lie
-- outside the United States, 140 places sit in Antarctica, and of all of them
-- only some are a plain swap. The rest (237 US places with the longitude's
-- sign flipped, foreign places Overture filed as US, dropped digits) are left
-- alone here: a swap is the one repair the row itself proves. New rows of
-- every kind are refused at write time by `placeOutsideCountry`
-- (packages/contracts/src/place-country.ts).
--
-- A row is swapped only when all four hold, so a correct place is never moved:
--
-- 1. The stored point is outside its country's extent. The extent is read
--    from the places themselves: per country (at least 100 places), the
--    0.5th to 99.5th percentile of latitude and of longitude over 1-degree
--    bins, widened by 3 degrees. The widening keeps border towns (Sidi
--    Barrani, Egypt, is correct and sits just past Egypt's percentile box).
-- 2. The swapped point, (lat, lng) read as (lng, lat), is a valid point
--    inside that extent.
-- 3. Few places of ANY country are near the stored point: under 30 in the
--    3x3 block of 1-degree cells around it. This keeps a correct point whose
--    country code is wrong (a Kenyan beach resort filed as `ES`: its swap
--    lands in Spain, but its stored point is among Kenya's places).
-- 4. Many places of the stated country are near the swapped point: at least
--    20 in the 3x3 block around it.
--
-- (1) alone is not enough where a country's latitudes and longitudes overlap
-- (Russia, Turkey, Egypt, Nigeria): a correct place there swaps into its own
-- country too. Usinsk (66.0N, 57.6E) and Elista (46.3N, 44.3E) are correct,
-- in sparse cells, and inside Russia's extent, so (1) keeps them.
--
-- On the 2026-12-10 dump this swaps 34 rows: the 27 US places in Antarctica
-- (Cobblestone hotels across Wisconsin, Pennsylvania, Illinois, Indiana and
-- Ohio among them), Hotel Saarburger Hof (Saarburg, DE), The Chester
-- Grosvenor (Chester, GB), three Tuğba Kuruyemiş branches (Bergama, Ankara,
-- Salihli, TR), and two whose swap lands in their country but not in their
-- town (Bar do Nelito, Canelinha, BR; Grill Express, Luanda, AO), which are
-- no worse for it. Run again, it swaps nothing: a swapped row is inside its
-- extent.
--
-- The map: `In view` reads `places` and sees the change at once. The cluster
-- index (`map_clusters`, `map_points`) is derived state that this UPDATE
-- does not notify; MapIndexActor's nightly `rebuild` (and the watchdog's
-- rebuild after a boot) rebuilds it from `places` and picks the rows up.
-- Until then the 34 marks stay where they were.
--
-- Locks and runtime: one statement. It reads `places` twice (one aggregate
-- pass for the 1-degree cells, one filtered pass for the rows outside their
-- extent) under ACCESS SHARE, and takes ROW EXCLUSIVE on `places` for the
-- UPDATE, which locks only the rows it swaps. Reads and writes of every
-- other row carry on. Measured on the 7,173,575 rows of the 2026-12-10 dump
-- loaded as (id, country_code, location): see the PR for the time. The
-- `set_places_updated_at` trigger stamps `updated_at` on the swapped rows.
--
-- Down: none. A swap is its own inverse, so the swapped ids (listed in the
-- PR) could be swapped back by hand, but nothing would want them back.
WITH cells AS MATERIALIZED (
  SELECT coalesce(country_code::text, '') AS cc,
         floor(ST_Y(location::geometry))::int AS la,
         floor(ST_X(location::geometry))::int AS lo,
         count(*)::int AS n
    FROM public.places
   WHERE location IS NOT NULL
   GROUP BY 1, 2, 3
),
any_cells AS MATERIALIZED (
  SELECT la, lo, sum(n)::int AS n FROM cells GROUP BY la, lo
),
lat_cum AS (
  SELECT cc, bin,
         sum(n) OVER (PARTITION BY cc ORDER BY bin) AS cum,
         sum(n) OVER (PARTITION BY cc) AS tot
    FROM (SELECT cc, la AS bin, sum(n) AS n FROM cells WHERE cc <> '' GROUP BY cc, la) b
),
lng_cum AS (
  SELECT cc, bin,
         sum(n) OVER (PARTITION BY cc ORDER BY bin) AS cum,
         sum(n) OVER (PARTITION BY cc) AS tot
    FROM (SELECT cc, lo AS bin, sum(n) AS n FROM cells WHERE cc <> '' GROUP BY cc, lo) b
),
extents AS MATERIALIZED (
  SELECT a.cc,
         a.lo_bin - 3 AS lat_lo, a.hi_bin + 1 + 3 AS lat_hi,
         o.lo_bin - 3 AS lng_lo, o.hi_bin + 1 + 3 AS lng_hi
    FROM (SELECT cc, max(tot) AS tot,
                 min(bin) FILTER (WHERE cum >= 0.005 * tot) AS lo_bin,
                 min(bin) FILTER (WHERE cum >= 0.995 * tot) AS hi_bin
            FROM lat_cum GROUP BY cc) a
    JOIN (SELECT cc,
                 min(bin) FILTER (WHERE cum >= 0.005 * tot) AS lo_bin,
                 min(bin) FILTER (WHERE cum >= 0.995 * tot) AS hi_bin
            FROM lng_cum GROUP BY cc) o USING (cc)
   WHERE a.tot >= 100
),
outside AS MATERIALIZED (
  SELECT p.id, e.cc, ST_Y(p.location::geometry) AS lat, ST_X(p.location::geometry) AS lng
    FROM public.places p
    JOIN extents e ON e.cc = p.country_code::text
   WHERE NOT (ST_Y(p.location::geometry) BETWEEN e.lat_lo AND e.lat_hi
              AND ST_X(p.location::geometry) BETWEEN e.lng_lo AND e.lng_hi)
     AND ST_X(p.location::geometry) BETWEEN e.lat_lo AND e.lat_hi
     AND ST_Y(p.location::geometry) BETWEEN e.lng_lo AND e.lng_hi
     AND abs(ST_X(p.location::geometry)) <= 90
),
neighbours AS (
  SELECT i, j FROM generate_series(-1, 1) AS i, generate_series(-1, 1) AS j
),
near_stored AS (
  SELECT o.id, coalesce(sum(c.n), 0) AS n
    FROM outside o
   CROSS JOIN neighbours d
    LEFT JOIN any_cells c
      ON c.la = floor(o.lat)::int + d.i
     AND c.lo = ((floor(o.lng)::int + d.j + 180) % 360 + 360) % 360 - 180
   GROUP BY o.id
),
near_swapped AS (
  SELECT o.id, coalesce(sum(c.n), 0) AS n
    FROM outside o
   CROSS JOIN neighbours d
    LEFT JOIN cells c
      ON c.cc = o.cc
     AND c.la = floor(o.lng)::int + d.i
     AND c.lo = ((floor(o.lat)::int + d.j + 180) % 360 + 360) % 360 - 180
   GROUP BY o.id
)
UPDATE public.places p
   SET location = ST_SetSRID(ST_MakePoint(o.lat, o.lng), 4326)::geography
  FROM outside o
  JOIN near_stored s ON s.id = o.id
  JOIN near_swapped w ON w.id = o.id
 WHERE p.id = o.id
   AND s.n < 30
   AND w.n >= 20;
