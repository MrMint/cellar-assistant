-- mapperf (P1, rulings L2, L13, L14): the map's cluster index.
--
-- Hand-written lane: two tables tables.ts does not declare (like the
-- `map_points` view), so the snapshot carries no deltas. They hold derived
-- state owned by one writer, `MapIndexActor` (services/actors), which builds
-- them from `map_points` and keeps them current from the outbox; nothing else
-- writes them. No CREATE INDEX: the lookups are the constraints' own indexes,
-- so `target-indexes.test.ts` has nothing to declare.
--
-- map_clusters: one row per mark per zoom, supercluster's rule (a 40 px radius
-- on 512 px tiles, best place first). z 0..17; above 17 every place is its own
-- mark. x, y are EPSG:3857; (tx, ty) is the z-tile holding (x, y), computed
-- once as floor((x + R) / tile width), so a mark on a tile edge belongs to
-- exactly one tile. A tile reads its own and its 8 neighbours' marks through
-- the primary key's (z, tx, ty) prefix. parent_id is the mark at z - 1 that
-- claimed this one (null at z 0); best_id is the best place it holds by the
-- tile's tie-break (rating desc nulls last, rating_count desc, name, id).
--
-- map_place_leaf: each shared place's z-17 mark, the bottom of its chain.
--
-- Created empty: the first build runs after deploy (MapIndexActor.rebuild),
-- never inside db:migrate (L14), and tiles fall back to the live path until it
-- completes.
create table public.map_clusters (
  z smallint not null check (z between 0 and 17),
  id bigint not null,
  x double precision not null,
  y double precision not null,
  n integer not null check (n >= 1),
  best_id uuid not null,
  parent_id bigint,
  tx integer not null,
  ty integer not null,
  constraint map_clusters_pkey primary key (z, tx, ty, id),
  constraint map_clusters_z_id_key unique (z, id)
);

create table public.map_place_leaf (
  place_id uuid not null,
  leaf_id bigint not null,
  constraint map_place_leaf_pkey primary key (place_id)
);
