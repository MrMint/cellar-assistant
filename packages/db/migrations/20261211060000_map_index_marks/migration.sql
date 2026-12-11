-- mapperf fix round (rulings L17, L18; FIX.md F-1, F-2, F-4): the cluster
-- index's new shape.
--
-- Hand-written lane, like 20261211020000_map_cluster_index and
-- 20261211030000_map_index_build: tables.ts declares none of these tables, so
-- the snapshot carries no deltas, and no CREATE INDEX (the lookups stay the
-- constraints' own indexes). One writer, MapIndexActor
-- (services/actors/src/lib/map-index.ts).
--
-- 1. The index serves z 0..12 only (L17, contracts MARKS_CLUSTER_MAX_ZOOM);
--    from z13 tiles carry raw points. So a place's leaf (map_place_leaf) is
--    now its z-12 mark, and the z13..17 rows go.
-- 2. Each mark counts its places by kind (L18): `kinds[i]` counts places of
--    contracts MAP_KINDS[i] (food, bar, beer, wine, coffee, shop, hotel; FR-8)
--    and the last slot the rest, so `kinds` always sums to `n`: disjoint,
--    keyed by the place's primary-category kind, exact, so the kind chips at
--    z <= 12 can be served from it. Eight slots, checked here; a change to
--    MAP_KINDS is a migration. The default is only there so a row
--    written without it is well-formed; the build always writes it.
-- 3. `area`: the district a mark's places share, when at least 90% of them
--    share one the data names (places.locality, e.g. a Tokyo ward); null
--    otherwise.
-- 4. map_place_leaf (and _next) gain the place's kind slot as indexed
--    (0..7, the same slots as `kinds`), so an incremental update knows which
--    slot to take a place out of after its row has changed or gone, and can
--    tell a change of kind from a re-delivery.
-- 5. map_index_state gains `heartbeat_at` (a running build stamps it every
--    few seconds; a claim whose heartbeat is older than the stale window is
--    taken to have died, F-4) and `failures` (consecutive failed builds, the
--    retry's backoff exponent, F-2; reset by a successful swap).
--
-- Every index row is dropped and the state reset to 'empty': the rows written
-- before this have no kinds and reach z17, and the next build (armed due now
-- by MaintenanceActor's watchdog while the index is empty) replaces them.
-- Until it swaps, tiles take the live path (L14). Live and shadow tables get
-- the same columns and checks, and the checks' names carry the table's own
-- prefix so the build's rename swap moves them with the table.
truncate public.map_clusters, public.map_clusters_next,
         public.map_place_leaf, public.map_place_leaf_next,
         public.map_index_pending;

update public.map_index_state
   set status = 'empty', build_id = null, started_at = null, built_at = null,
       marks = null, ms = null, places = null, clamped = null
 where id = 1;

alter table public.map_clusters
  drop constraint if exists map_clusters_z_check,
  add constraint map_clusters_z_check check (z between 0 and 12),
  add column kinds integer[] not null default '{0,0,0,0,0,0,0,0}',
  add column area text,
  add constraint map_clusters_kinds_check check (cardinality(kinds) = 8);

alter table public.map_clusters_next
  drop constraint if exists map_clusters_next_z_check,
  add constraint map_clusters_next_z_check check (z between 0 and 12),
  add column kinds integer[] not null default '{0,0,0,0,0,0,0,0}',
  add column area text,
  add constraint map_clusters_next_kinds_check check (cardinality(kinds) = 8);

alter table public.map_place_leaf
  add column kind smallint not null default 7,
  add constraint map_place_leaf_kind_check check (kind between 0 and 7);

alter table public.map_place_leaf_next
  add column kind smallint not null default 7,
  add constraint map_place_leaf_next_kind_check check (kind between 0 and 7);

alter table public.map_index_state
  add column heartbeat_at timestamptz,
  add column failures integer not null default 0;
