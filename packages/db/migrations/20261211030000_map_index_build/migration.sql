-- mapperf (P1, rulings L2, L14): what MapIndexActor needs to build and keep
-- the cluster index the seam migration (20261211020000_map_cluster_index)
-- created.
--
-- Hand-written lane, like the seam: tables.ts declares none of these, so the
-- snapshot carries no deltas, and every lookup is a constraint's own index
-- (no CREATE INDEX, so target-indexes.test.ts has nothing to declare). One
-- writer, MapIndexActor (services/actors/src/lib/map-index.ts).
--
-- 1. map_place_leaf gains the place's indexed position (EPSG:3857, latitude
--    clamped to +-85.05). An incremental update compares it with the place's
--    current position to tell a move from a re-delivery. The seam's table is
--    empty here (nothing writes it before MapIndexActor, which ships with this
--    migration), so the columns need no default.
-- 2. Two child lookups for recomputing a mark's best place bottom-up: a mark's
--    children by (z, parent_id), a leaf's places by leaf_id. Unique
--    constraints because the id completes each key.
-- 3. Shadow tables the build writes into and then swaps with the live ones by
--    rename, in one transaction, so a reader sees the old index or the new
--    one, never a mix. Same columns and checks; their constraint names carry
--    `_next` and trade places with the live names on every swap.
-- 4. map_index_pending: ids placesChanged applied while a build ran. The
--    build's snapshot cannot see them, so the swap re-applies them to the
--    shadow before it goes live.
-- 5. map_index_state: the one row saying whether the live index has been
--    built (`status`), whether a build is running (`build_id`, `started_at`)
--    and the last build's numbers. Tiles read the index only once `status`
--    is 'ready' (L14); a running build does not change that.
alter table public.map_place_leaf
  add column x double precision not null,
  add column y double precision not null;

alter table public.map_clusters
  add constraint map_clusters_children_key unique (z, parent_id, id);

alter table public.map_place_leaf
  add constraint map_place_leaf_members_key unique (leaf_id, place_id);

create table public.map_clusters_next (
  z smallint not null check (z between 0 and 17),
  id bigint not null,
  x double precision not null,
  y double precision not null,
  n integer not null check (n >= 1),
  best_id uuid not null,
  parent_id bigint,
  tx integer not null,
  ty integer not null,
  constraint map_clusters_next_pkey primary key (z, tx, ty, id),
  constraint map_clusters_next_z_id_key unique (z, id),
  constraint map_clusters_next_children_key unique (z, parent_id, id)
);

create table public.map_place_leaf_next (
  place_id uuid not null,
  leaf_id bigint not null,
  x double precision not null,
  y double precision not null,
  constraint map_place_leaf_next_pkey primary key (place_id),
  constraint map_place_leaf_next_members_key unique (leaf_id, place_id)
);

create table public.map_index_pending (
  place_id uuid not null,
  constraint map_index_pending_pkey primary key (place_id)
);

create table public.map_index_state (
  id smallint not null default 1 check (id = 1),
  status text not null default 'empty'
    check (status in ('empty', 'ready')),
  build_id uuid,
  started_at timestamptz,
  built_at timestamptz,
  marks bigint,
  ms integer,
  places bigint,
  clamped integer,
  constraint map_index_state_pkey primary key (id)
);

insert into public.map_index_state (id, status) values (1, 'empty');
