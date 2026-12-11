/**
 * The map's one predicate, and the two reads over it (phase 5A MC-tiles,
 * rulings L18, L30, L31).
 *
 * `placesTile` draws a vector tile; `placesInView` lists and counts a box.
 * Both start from {@link pointsSql}, so a place is in the "In view" count
 * exactly when a tile draws it, either as a point or inside a cluster's count
 * (DSB-3, DSB-20, PLC-2, WALK-26).
 *
 * ## What the predicate holds
 *
 * `public.map_points` (the shared places: active, approved, located) plus the
 * viewer's own unshared places (X27), with the viewer id from the caller's
 * `ctx`, never from the request. Then the map's filters:
 *
 * - categories: the place's `kind` or any of its `categories`;
 * - minRating: `rating >= minRating`;
 * - tier lists: only ids already through `resolveTierListFilter` (L31). A
 *   filter the viewer may not see is `empty` and returns nothing; it is never
 *   reduced to "no filter";
 * - visit status: the viewer's own `user_place_interactions`, nobody else's.
 *
 * Boxes are half-open (west and south inclusive, east and north exclusive) so
 * a point on the line between two tiles is counted by exactly one of them.
 *
 * ## Why clustering is not `search_places_adaptive_cluster`
 *
 * That function samples the viewport and scales its cluster counts by an
 * estimate (`scale_factor`), so a bubble's number is not the number of places
 * behind it (DSB-14's "counts that match clusters"). Here clustering is
 * supercluster's rule (mapperf P2, L15): greedy, best place first, a radius
 * of `CLUSTER_RADIUS_PX` at the tile's zoom, a cluster at its members' mean,
 * and `count` exactly how many places it holds. Unfiltered tiles at
 * `CLUSTER_MAX_ZOOM` or below read that rule precomputed for the whole world
 * (`map_clusters`, `map_place_leaf`); filtered tiles, deeper tiles and an
 * index not yet built run the same rule live over the tile and a buffer.
 * The viewer's own places under review cluster like any other (F-210).
 *
 * Marks keep apart (F-207): seeds are never nearer than the radius, so marks
 * rarely touch, and a pin a disc would cover is counted in it instead. A mark
 * belongs to the tile holding its centre and is drawn whole by any tile it
 * reaches, so neighbouring tiles agree. Each place is still drawn exactly
 * once, as a pin or in one disc's count; a tile's marks can then count a
 * place just over its edge, while "In view" counts each place in the box it
 * stands in.
 */
import type {
  Ctx,
  MapPlaceRank,
  MapTownPoint,
} from "@cellar-assistant/contracts";
import {
  CLUSTER_MAX_ZOOM,
  CLUSTER_RADIUS_PX,
  CLUSTERS_LAYER,
  MAP_TILE_PX,
  MARKS_CLUSTER_MAX_ZOOM,
  PLACES_LAYER,
  TILE_EXTENT,
} from "@cellar-assistant/contracts";
import { type SQL, sql } from "@cellar-assistant/db/orm";
import Supercluster from "supercluster";
import type { DbOrTx } from "./db.ts";
import {
  type Box,
  filterClauses,
  type MapPointFilters,
  MERCATOR_R,
  photoSql,
  pointsNearSql,
  pointsSql,
  uuidArray,
} from "./map-points-sql.ts";
import type { TierListFilter } from "./tier-list-visibility.ts";

export type { MapPointFilters };

/**
 * The list a tile's rank is read from when the request names one: a filter of
 * exactly one tier list stands for the list the viewer came from (O-2). It is
 * honoured only when it is the viewer's own place list (see {@link ranksSql}).
 */
const fromListOf = (filter: TierListFilter): string | null =>
  filter.kind === "filter" && filter.ids.length === 1
    ? (filter.ids[0] ?? null)
    : null;

/**
 * One row per place in `pts` that sits on one of the viewer's own place lists:
 * `place_id`, `rank` (1-based, band desc then position, as the list page
 * orders it) and `band`, both on the list O-2 / L32 picks: `fromListId` when
 * it is one of those lists, else the biggest, then the most recently updated
 * (place-card.ts's rule). Without `fromListId`, `band` is the best band across
 * every list (the map's rule, `bandSql`). Nobody else's list is read, so a
 * rank is only ever the viewer's own.
 */
const ranksSql = (viewerId: string | null, fromListId: string | null): SQL => {
  if (viewerId === null) {
    return sql`(select null::uuid as place_id, null::int as rank, null::int as band where false)`;
  }
  const from = fromListId === null ? sql`null::uuid` : sql`${fromListId}::uuid`;
  return sql`(
    select picked.place_id, picked.rank,
           case when picked.is_from then picked.band else picked.best_band end as band,
           picked.list_id, picked.size, picked.added_at
    from (
      select r.place_id, r.rank, r.band, r.list_id, vl.size, r.added_at,
             coalesce(r.list_id = ${from}, false) as is_from,
             max(r.band) over (partition by r.place_id)::int as best_band,
             row_number() over (
               partition by r.place_id
               order by coalesce(r.list_id = ${from}, false) desc, vl.size desc,
                        vl.updated_at desc nulls last, vl.id asc, r.rank asc
             ) as pick
      from (
        select tl.id, tl.updated_at,
               (select count(*)::int from public.tier_list_items c
                where c.tier_list_id = tl.id) as size
        from public.tier_lists tl
        where tl.created_by_id = ${viewerId}::uuid
          and tl.list_type = 'place'
      ) vl
      join (
        select tli.tier_list_id as list_id, tli.place_id, tli.band::int as band,
               tli.created_at as added_at,
               row_number() over (
                 partition by tli.tier_list_id
                 order by tli.band desc, tli.position asc, tli.id asc
               )::int as rank
        from public.tier_list_items tli
        where tli.tier_list_id in (
          select own.id from public.tier_lists own
          where own.created_by_id = ${viewerId}::uuid and own.list_type = 'place'
        )
      ) r on r.list_id = vl.id
      where r.place_id in (select id from pts)
    ) picked
    where picked.pick = 1
  )`;
};

/**
 * H5-90 / F-148: the viewer's rank for each of `placeIds`, read through
 * {@link ranksSql} (the pins' own rule, so a row and its pin agree) with the
 * list named. No cap on how many lists or entries: only the ids asked are
 * ranked. A place on none of the viewer's lists has no row; a `fromListId`
 * that is not the viewer's own changes nothing.
 */
export const placeRanksFor = async (
  db: DbOrTx,
  ctx: Ctx,
  placeIds: readonly string[],
  fromListId: string | null,
): Promise<readonly MapPlaceRank[]> => {
  if (ctx.viewerId === null || placeIds.length === 0) return [];
  const ids = sql.join(
    placeIds.map((id) => sql`${id}::uuid`),
    sql`, `,
  );
  const { rows } = await db.execute<{
    place_id: string;
    rank: number;
    band: number;
    list_id: string;
    list_name: string;
    size: number;
    added_at: string | Date | null;
  }>(sql`
    with pts as (select unnest(array[${ids}]) as id)
    select rk.place_id, rk.rank, rk.band, rk.list_id, tl.name as list_name, rk.size,
           rk.added_at
    from ${ranksSql(ctx.viewerId, fromListId)} rk
    join public.tier_lists tl on tl.id = rk.list_id
    order by rk.place_id
  `);
  return rows.map((row) => ({
    placeId: row.place_id,
    rank: Number(row.rank),
    band: Number(row.band),
    listId: row.list_id,
    listName: row.list_name,
    of: Number(row.size),
    addedAt:
      row.added_at === null ? null : new Date(row.added_at).toISOString(),
  }));
};

/* -------------------------------------------------------------------------- */
/* Tiles                                                                       */
/* -------------------------------------------------------------------------- */

export type TileAddress = {
  readonly z: number;
  readonly x: number;
  readonly y: number;
  /**
   * The list the map was opened from (`/map?list=`, H5-24 / FR-16): the
   * pins' rank and band read on it, else on a one-list filter's list.
   * Honoured only when it is the viewer's own place list (`ranksSql`).
   */
  readonly fromListId?: string | null;
};

/** A tile's EPSG:3857 box (y up) and side, computed once (L13). */
export type TileEnvelope = {
  readonly xmin: number;
  readonly ymin: number;
  readonly xmax: number;
  readonly ymax: number;
  readonly width: number;
};

export const tileEnvelope = (z: number, x: number, y: number): TileEnvelope => {
  const width = (2 * MERCATOR_R) / 2 ** z;
  return {
    xmin: -MERCATOR_R + x * width,
    xmax: -MERCATOR_R + (x + 1) * width,
    ymax: MERCATOR_R - y * width,
    ymin: MERCATOR_R - (y + 1) * width,
    width,
  };
};

/** The cluster radius in metres at a zoom: 40 CSS px of a 512 px tile. */
export const clusterRadiusM = (z: number): number =>
  ((2 * MERCATOR_R) / 2 ** z) * (CLUSTER_RADIUS_PX / MAP_TILE_PX);

/**
 * The MVT buffer in tile units: a mark whose centre is within a radius of the
 * tile is encoded too, so a disc on the edge is drawn whole by both tiles.
 * Each mark still belongs to the one tile holding its centre.
 */
const TILE_BUFFER = Math.ceil((CLUSTER_RADIUS_PX / MAP_TILE_PX) * TILE_EXTENT);

/** One place's pin, its properties as the client reads them. */
type Pin = {
  readonly id: string;
  readonly name: string;
  readonly kind: string | null;
  readonly band: number | null;
  readonly rank: number | null;
  readonly rating: number | null;
  readonly ratingCount: number;
  readonly mine: boolean;
  readonly reviewStatus: string;
};

/** A mark to encode: a pin (one place) or a cluster (two or more). */
type Mark =
  | {
      readonly kind: "pin";
      readonly x: number;
      readonly y: number;
      readonly pin: Pin;
    }
  | {
      readonly kind: "cluster";
      readonly x: number;
      readonly y: number;
      readonly id: string;
      readonly count: number;
      readonly name: string;
      readonly band: number | null;
      readonly rank: number | null;
    };

/** The tie-break both the index and the live path cluster in (best first). */
type Ordered = {
  readonly id: string;
  readonly name: string;
  readonly rating: number | null;
  readonly ratingCount: number;
};

const compareOrder = (a: Ordered, b: Ordered): number => {
  if (a.rating !== b.rating) {
    if (a.rating === null) return 1;
    if (b.rating === null) return -1;
    return b.rating - a.rating;
  }
  if (a.ratingCount !== b.ratingCount) return b.ratingCount - a.ratingCount;
  if (a.name !== b.name) return a.name < b.name ? -1 : 1;
  return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
};

/** A ranked place, best first: band desc, then rank asc, then the order. */
type Ranked = Ordered & { readonly band: number; readonly rank: number };

const compareRanked = (a: Ranked, b: Ranked): number =>
  b.band - a.band || a.rank - b.rank || compareOrder(a, b);

const isUnfiltered = (filters: MapPointFilters): boolean =>
  filters.categories.length === 0 &&
  filters.minRating === null &&
  filters.tierListFilter.kind === "none" &&
  filters.visitStatus === null;

/**
 * One tile as MVT bytes (empty when it holds nothing). mapperf P2:
 *
 * - **Unfiltered at z ≤ `CLUSTER_MAX_ZOOM`:** the cluster index
 *   (`map_clusters`, built by `MapIndexActor`), plus the viewer's overlay,
 *   live and small: their own unshared places folded into the nearest mark
 *   within the radius (else a pin of their own), and their ranks and bands.
 * - **Filtered, above `CLUSTER_MAX_ZOOM`, or an index not built yet (L14):**
 *   the live path. The filtered points in the tile and a buffer around it,
 *   clustered here with supercluster on the same rule.
 *
 * Either way marks are never nearer than the radius, each place is drawn
 * once (as a pin or in one count), and a mark belongs to the tile holding its
 * centre; marks within a radius of the tile are encoded in its buffer.
 */
export const placesTile = async (
  db: DbOrTx,
  ctx: Ctx,
  tile: TileAddress,
  filters: MapPointFilters,
): Promise<Buffer> => {
  const env = tileEnvelope(tile.z, tile.x, tile.y);
  const fromListId = tile.fromListId ?? fromListOf(filters.tierListFilter);
  let marks: readonly Mark[] | null = null;
  // The index holds z0..12 (L17, fix-index); deeper tiles are live until
  // fix-tiles serves raw points there.
  if (tile.z <= MARKS_CLUSTER_MAX_ZOOM && isUnfiltered(filters)) {
    marks = await indexMarks(db, ctx, tile, env, fromListId);
  }
  if (marks === null) {
    marks = await liveMarks(db, ctx, tile, env, filters, fromListId);
  }
  return encodeTile(db, env, marks);
};

/* -- the index path --------------------------------------------------------- */

type IndexRead = {
  ready: boolean;
  marks: {
    id: string;
    x: number;
    y: number;
    n: number;
    best_id: string;
    name: string | null;
    kind: string | null;
    rating: number | null;
    rating_count: number | null;
    mine: boolean | null;
  }[];
  own: {
    id: string;
    x: number;
    y: number;
    name: string;
    kind: string | null;
    rating: number | null;
    rating_count: number;
    review_status: string;
  }[];
  ranked: {
    place_id: string;
    mark: string | null;
    rank: number;
    band: number;
    name: string;
    rating: number | null;
    rating_count: number;
  }[];
};

/** A 3857 box as the shared predicate's `Box`. */
const box3857 = (
  xmin: number,
  ymin: number,
  xmax: number,
  ymax: number,
): Box => ({
  srid: 3857,
  xmin: sql`${xmin}::float8`,
  ymin: sql`${ymin}::float8`,
  xmax: sql`${xmax}::float8`,
  ymax: sql`${ymax}::float8`,
});

/**
 * The tile's marks from the index, with the viewer's overlay, or `null` when
 * the index has not been built yet (L14: the live path answers instead).
 */
const indexMarks = async (
  db: DbOrTx,
  ctx: Ctx,
  tile: TileAddress,
  env: TileEnvelope,
  fromListId: string | null,
): Promise<readonly Mark[] | null> => {
  const { z, x, y } = tile;
  const viewer = ctx.viewerId;
  const r = clusterRadiusM(z);
  // Marks are read two radii out (an own place in the buffer may fold into
  // one), places four (a place sits within about two radii of its mark).
  const markBox = {
    xmin: env.xmin - 2 * r,
    ymin: env.ymin - 2 * r,
    xmax: env.xmax + 2 * r,
    ymax: env.ymax + 2 * r,
  };
  const placeBox = box3857(
    env.xmin - 4 * r,
    env.ymin - 4 * r,
    env.xmax + 4 * r,
    env.ymax + 4 * r,
  );
  const inPlaceBox = (column: SQL) => pointsNearSql(placeBox, column);
  const xy3857 = (column: SQL) => sql`ST_Transform(${column}::geometry, 3857)`;
  const ownSql =
    viewer === null
      ? sql`select null::uuid as id, null::geometry as g, null::text as name,
              null::text as kind, null::float8 as rating, 0 as rating_count,
              null::text as review_status where false`
      : sql`select p.id, ${xy3857(sql`p.location`)} as g, p.name,
                   p.primary_category as kind, p.rating::float8 as rating,
                   coalesce(p.review_count, 0)::int as rating_count,
                   p.review_status::text as review_status
            from public.places p
            where p.created_by = ${viewer}::uuid
              and p.review_status <> 'approved'
              and p.is_active is true
              and p.location is not null
              and ${inPlaceBox(sql`p.location`)}`;
  const listedSql =
    viewer === null
      ? sql`select null::uuid as id where false`
      : sql`select distinct tli.place_id as id
            from public.tier_list_items tli
            join public.tier_lists tl on tl.id = tli.tier_list_id
            join public.places p on p.id = tli.place_id
            where tl.created_by_id = ${viewer}::uuid
              and tl.list_type = 'place'
              and p.location is not null
              and ${inPlaceBox(sql`p.location`)}`;
  const { rows } = await db.execute<IndexRead>(sql`
    with recursive marks as materialized (
      select c.id, c.x, c.y, c.n, c.best_id
      from public.map_clusters c
      where c.z = ${z}::smallint
        and c.tx between ${x - 1}::int and ${x + 1}::int
        and c.ty between ${y - 1}::int and ${y + 1}::int
        and c.x >= ${markBox.xmin}::float8 and c.x < ${markBox.xmax}::float8
        and c.y >= ${markBox.ymin}::float8 and c.y < ${markBox.ymax}::float8
    ),
    own as materialized (${ownSql}),
    pts as materialized (
      ${listedSql}
      union
      select own.id from own
    ),
    ranks as materialized (select * from ${ranksSql(viewer, fromListId)} rk),
    chain as (
      select rk.place_id, l.leaf_id as mark, ${MARKS_CLUSTER_MAX_ZOOM}::int as z
      from ranks rk
      join public.map_place_leaf l on l.place_id = rk.place_id
      union all
      select ch.place_id, c.parent_id, ch.z - 1
      from chain ch
      join public.map_clusters c on c.z = ch.z and c.id = ch.mark
      where ch.z > ${z}::int and c.parent_id is not null
    )
    select
      exists (select 1 from public.map_clusters where z = 0) as ready,
      (select coalesce(json_agg(json_build_object(
          'id', m.id::text, 'x', m.x, 'y', m.y, 'n', m.n,
          'best_id', m.best_id, 'name', p.name, 'kind', p.primary_category,
          'rating', p.rating::float8,
          'rating_count', coalesce(p.review_count, 0)::int,
          'mine', ${viewer === null ? sql`false` : sql`coalesce(p.created_by = ${viewer}::uuid, false)`}
        )), '[]'::json)
       from marks m left join public.places p on p.id = m.best_id) as marks,
      (select coalesce(json_agg(json_build_object(
          'id', o.id, 'x', ST_X(o.g), 'y', ST_Y(o.g), 'name', o.name,
          'kind', o.kind, 'rating', o.rating, 'rating_count', o.rating_count,
          'review_status', o.review_status
        )), '[]'::json) from own o) as own,
      (select coalesce(json_agg(json_build_object(
          'place_id', rk.place_id, 'mark', ch.mark::text, 'rank', rk.rank,
          'band', rk.band, 'name', p.name, 'rating', p.rating::float8,
          'rating_count', coalesce(p.review_count, 0)::int
        )), '[]'::json)
       from ranks rk
       join public.places p on p.id = rk.place_id
       left join chain ch on ch.place_id = rk.place_id and ch.z = ${z}::int
      ) as ranked
  `);
  const read = rows[0];
  if (read === undefined || !read.ready) return null;
  return overlay(tile, env, read);
};

type Building = {
  x: number;
  y: number;
  id: string;
  n: number;
  best: Ordered;
  pin: Pin | null;
  ranked: Ranked | null;
  band: number | null;
};

/** The index's marks plus the viewer's own places and ranks → marks to draw. */
const overlay = (
  tile: TileAddress,
  env: TileEnvelope,
  read: IndexRead,
): readonly Mark[] => {
  const r = clusterRadiusM(tile.z);
  const marks = new Map<string, Building>();
  for (const m of read.marks) {
    const best: Ordered = {
      id: m.best_id,
      name: m.name ?? "",
      rating: m.rating,
      ratingCount: m.rating_count ?? 0,
    };
    marks.set(m.id, {
      x: m.x,
      y: m.y,
      id: `${tile.z}/${m.id}`,
      n: m.n,
      best,
      pin:
        m.n === 1 && m.name !== null
          ? {
              id: m.best_id,
              name: m.name,
              kind: m.kind,
              band: null,
              rank: null,
              rating: m.rating,
              ratingCount: m.rating_count ?? 0,
              mine: m.mine ?? false,
              reviewStatus: "approved",
            }
          : null,
      ranked: null,
      band: null,
    });
  }
  const rankOf = new Map(read.ranked.map((row) => [row.place_id, row]));
  const addRank = (mark: Building, placeId: string): void => {
    const row = rankOf.get(placeId);
    if (row === undefined) return;
    const ranked: Ranked = {
      id: placeId,
      name: row.name,
      rating: row.rating,
      ratingCount: row.rating_count,
      band: Number(row.band),
      rank: Number(row.rank),
    };
    mark.band = Math.max(mark.band ?? ranked.band, ranked.band);
    if (mark.ranked === null || compareRanked(ranked, mark.ranked) < 0) {
      mark.ranked = ranked;
    }
  };
  for (const row of read.ranked) {
    const mark = row.mark === null ? undefined : marks.get(row.mark);
    if (mark !== undefined) addRank(mark, row.place_id);
  }
  // The viewer's own unshared places, best first, each into the nearest mark
  // within the radius, else a pin of its own that later ones may join.
  const own = [...read.own].sort((a, b) =>
    compareOrder(
      { id: a.id, name: a.name, rating: a.rating, ratingCount: a.rating_count },
      { id: b.id, name: b.name, rating: b.rating, ratingCount: b.rating_count },
    ),
  );
  for (const place of own) {
    const ordered: Ordered = {
      id: place.id,
      name: place.name,
      rating: place.rating,
      ratingCount: place.rating_count,
    };
    let nearest: Building | null = null;
    let nearestD = r * r;
    for (const mark of marks.values()) {
      const d = (mark.x - place.x) ** 2 + (mark.y - place.y) ** 2;
      if (d < nearestD || (d === nearestD && nearest === null && d < r * r)) {
        nearest = mark;
        nearestD = d;
      }
    }
    if (nearest === null) {
      const mark: Building = {
        x: place.x,
        y: place.y,
        id: `${tile.z}/p/${place.id}`,
        n: 1,
        best: ordered,
        pin: {
          id: place.id,
          name: place.name,
          kind: place.kind,
          band: null,
          rank: null,
          rating: place.rating,
          ratingCount: place.rating_count,
          mine: true,
          reviewStatus: place.review_status,
        },
        ranked: null,
        band: null,
      };
      addRank(mark, place.id);
      marks.set(mark.id, mark);
      continue;
    }
    nearest.n += 1;
    nearest.pin = null;
    if (compareOrder(ordered, nearest.best) < 0) nearest.best = ordered;
    addRank(nearest, place.id);
  }
  return [...marks.values()]
    .filter((mark) => nearTile(env, mark.x, mark.y, r))
    .map((mark) => toMark(mark));
};

/** Whether a mark's disc reaches into the tile (its centre within a radius). */
const nearTile = (
  env: TileEnvelope,
  x: number,
  y: number,
  r: number,
): boolean =>
  x >= env.xmin - r &&
  x < env.xmax + r &&
  y >= env.ymin - r &&
  y < env.ymax + r;

const toMark = (mark: Building): Mark => {
  if (mark.n === 1 && mark.pin !== null) {
    return {
      kind: "pin",
      x: mark.x,
      y: mark.y,
      pin: {
        ...mark.pin,
        band: mark.ranked?.band ?? null,
        rank: mark.ranked?.rank ?? null,
      },
    };
  }
  // The Map board: a cluster is ringed in its best place's band and labelled
  // with that place's name; with none of the viewer's places, the best place.
  return {
    kind: "cluster",
    x: mark.x,
    y: mark.y,
    id: mark.id,
    count: mark.n,
    name: mark.ranked?.name ?? mark.best.name,
    band: mark.band,
    rank: mark.ranked?.rank ?? null,
  };
};

/* -- the live path ---------------------------------------------------------- */

/**
 * How far past the tile the live path reads, in radii. A mark's centre and
 * membership depend on places a little beyond the radius (the clustering is
 * hierarchical, from z17 up), so two tiles that each read less disagree about
 * a mark on their shared edge.
 */
const LIVE_REACH_RADII = 4;

type LiveRow = {
  id: string;
  name: string;
  kind: string | null;
  rating: number | string | null;
  rating_count: number;
  mine: boolean;
  review_status: string;
  x: number;
  y: number;
  rank: number | null;
  band: number | null;
};

/** What each supercluster point and cluster carries: indices into the rows. */
export type LiveProps = {
  /** The best place by the order (its index, rows being sorted). */
  o: number;
  /** The best ranked place's index, or -1. */
  k: number;
  /** The best band among its places, or -1. */
  b: number;
};

const lngOf = (x: number): number => (x / MERCATOR_R) * 180;
const latOf = (y: number): number =>
  (Math.atan(Math.sinh((y / MERCATOR_R) * Math.PI)) * 180) / Math.PI;
const xOf = (lng: number): number => (lng / 180) * MERCATOR_R;
const yOf = (lat: number): number =>
  (Math.log(Math.tan(Math.PI / 4 + (lat * Math.PI) / 360)) * MERCATOR_R) /
  Math.PI;

/** A point for {@link clusterLive}, in EPSG:3857. */
export type LivePoint = {
  readonly x: number;
  readonly y: number;
  readonly band: number | null;
  readonly rank: number | null;
};

/**
 * supercluster over `points`, which are already in the index's order (best
 * first): 40 px on 512 px tiles, z17 down to `z` (L15: the npm algorithm, no
 * settle pass). Each mark carries `o`, its best point's index (the seed's, as
 * the seed is visited first), `b`, its best band, and `k`, the index of its
 * best ranked point by `rankedBetter`, or -1.
 */
export const clusterLive = (
  points: readonly LivePoint[],
  z: number,
  rankedBetter: (a: number, b: number) => boolean,
): Supercluster<LiveProps, LiveProps> => {
  const index = new Supercluster<LiveProps, LiveProps>({
    radius: CLUSTER_RADIUS_PX,
    extent: MAP_TILE_PX,
    minZoom: z,
    maxZoom: CLUSTER_MAX_ZOOM,
    minPoints: 2,
    map: (props) => ({ o: props.o, k: props.k, b: props.b }),
    reduce: (acc, props) => {
      if (props.o < acc.o) acc.o = props.o;
      if (props.b > acc.b) acc.b = props.b;
      if (props.k >= 0 && (acc.k < 0 || rankedBetter(props.k, acc.k))) {
        acc.k = props.k;
      }
    },
  });
  index.load(
    points.map((point, i) => ({
      type: "Feature" as const,
      properties: {
        o: i,
        k: point.band !== null && point.rank !== null ? i : -1,
        b: point.band ?? -1,
      },
      geometry: {
        type: "Point" as const,
        coordinates: [lngOf(point.x), latOf(point.y)],
      },
    })),
  );
  return index;
};

/**
 * The filtered points in the tile and two radii around it, clustered here on
 * the index's rule (supercluster, 40 px, best place first). At z ≥ 18 every
 * place is its own pin.
 */
const liveMarks = async (
  db: DbOrTx,
  ctx: Ctx,
  tile: TileAddress,
  env: TileEnvelope,
  filters: MapPointFilters,
  fromListId: string | null,
): Promise<readonly Mark[]> => {
  const { z } = tile;
  const clustered = z <= CLUSTER_MAX_ZOOM;
  const r = clusterRadiusM(z);
  const reach = clustered ? LIVE_REACH_RADII * r : 0;
  const points = pointsSql(
    ctx.viewerId,
    box3857(
      env.xmin - reach,
      env.ymin - reach,
      env.xmax + reach,
      env.ymax + reach,
    ),
    filters,
  );
  if (points === null) return [];
  const viewer = ctx.viewerId;
  const { rows: raw } = await db.execute<LiveRow>(sql`
    with pts as materialized (select * from ${points} pts),
    ranks as materialized (select * from ${ranksSql(viewer, fromListId)} rk)
    select pts.id::text as id, pts.name, pts.kind, pts.rating::float8 as rating,
           pts.rating_count, pts.review_status, pts.x, pts.y,
           ${viewer === null ? sql`false` : sql`coalesce(pts.created_by = ${viewer}::uuid, false)`} as mine,
           rk.rank, rk.band
    from pts
    left join ranks rk on rk.place_id = pts.id
    order by pts.rating desc nulls last, pts.rating_count desc, pts.name asc,
             pts.id asc
  `);
  const rows = raw.map((row) => ({
    ...row,
    rating: row.rating === null ? null : Number(row.rating),
    rank: row.rank === null ? null : Number(row.rank),
    band: row.band === null ? null : Number(row.band),
  }));
  const pinOf = (row: (typeof rows)[number]): Pin => ({
    id: row.id,
    name: row.name,
    kind: row.kind,
    band: row.band,
    rank: row.rank,
    rating: row.rating,
    ratingCount: row.rating_count,
    mine: row.mine,
    reviewStatus: row.review_status,
  });
  if (!clustered) {
    return rows
      .filter((row) => nearTile(env, row.x, row.y, 0))
      .map((row) => ({ kind: "pin", x: row.x, y: row.y, pin: pinOf(row) }));
  }
  const rankedAt = (i: number): Ranked | null => {
    const row = rows[i];
    if (row === undefined || row.band === null || row.rank === null) {
      return null;
    }
    return {
      id: row.id,
      name: row.name,
      rating: row.rating,
      ratingCount: row.rating_count,
      band: row.band,
      rank: row.rank,
    };
  };
  const index = clusterLive(
    rows.map((row) => ({ x: row.x, y: row.y, band: row.band, rank: row.rank })),
    z,
    (a, b) => {
      const mine = rankedAt(a);
      const theirs = rankedAt(b);
      return (
        mine !== null && (theirs === null || compareRanked(mine, theirs) < 0)
      );
    },
  );
  const marks: Mark[] = [];
  const features = index.getClusters(
    [
      lngOf(env.xmin - r),
      latOf(env.ymin - r),
      lngOf(env.xmax + r),
      latOf(env.ymax + r),
    ],
    z,
  );
  for (const feature of features) {
    const [lng, lat] = feature.geometry.coordinates as [number, number];
    const x = xOf(lng);
    const y = yOf(lat);
    if (!nearTile(env, x, y, r)) continue;
    const props = feature.properties;
    const best = rows[props.o];
    if (best === undefined) continue;
    if ("cluster" in props && props.cluster === true) {
      const ranked = props.k >= 0 ? rankedAt(props.k) : null;
      marks.push({
        kind: "cluster",
        x,
        y,
        id: `${z}/p/${best.id}`,
        count: props.point_count,
        name: ranked?.name ?? best.name,
        band: props.b >= 0 ? props.b : null,
        rank: ranked?.rank ?? null,
      });
    } else {
      // A lone point keeps its own coordinates, exactly.
      marks.push({ kind: "pin", x: best.x, y: best.y, pin: pinOf(best) });
    }
  }
  return marks;
};

/* -- encoding --------------------------------------------------------------- */

/**
 * Marks → MVT bytes, `clusters` then `places`, in one statement. A pin's
 * photo is read here, for the pins drawn only. A null property is absent
 * from its feature.
 */
const encodeTile = async (
  db: DbOrTx,
  env: TileEnvelope,
  marks: readonly Mark[],
): Promise<Buffer> => {
  if (marks.length === 0) return Buffer.alloc(0);
  const clusters = marks.flatMap((mark) =>
    mark.kind === "cluster"
      ? [
          {
            id: mark.id,
            count: mark.count,
            name: mark.name,
            band: mark.band,
            rank: mark.band === null ? null : mark.rank,
            x: mark.x,
            y: mark.y,
          },
        ]
      : [],
  );
  const pins = marks.flatMap((mark) =>
    mark.kind === "pin" ? [{ ...mark.pin, x: mark.x, y: mark.y }] : [],
  );
  const envelope = sql`ST_MakeEnvelope(${env.xmin}::float8, ${env.ymin}::float8, ${env.xmax}::float8, ${env.ymax}::float8, 3857)`;
  const geom = (alias: string) =>
    sql`ST_AsMVTGeom(ST_SetSRID(ST_MakePoint(${sql.raw(alias)}.x, ${sql.raw(alias)}.y), 3857), ${envelope}, ${TILE_EXTENT}, ${TILE_BUFFER}, false)`;
  const { rows } = await db.execute<{ bytes: Buffer | Uint8Array | null }>(sql`
    with c as (
      select * from json_to_recordset(${JSON.stringify(clusters)}::json) as t(
        id text, count int, name text, band int, rank int, x float8, y float8)
    ),
    p as (
      select * from json_to_recordset(${JSON.stringify(pins)}::json) as t(
        id text, name text, kind text, band int, rank int, rating float8,
        "ratingCount" int, mine boolean, "reviewStatus" text, x float8, y float8)
    ),
    cluster_rows as (
      select c.id, c.count, c.name, c.band, c.rank, ${geom("c")} as geom from c
    ),
    point_rows as (
      select p.id, p.name, p.kind, p.band, p.rank, p.rating, p."ratingCount",
             ${photoSql(sql`p.id::uuid`)}::text as "photoId",
             p.mine, p."reviewStatus", ${geom("p")} as geom
      from p
    )
    select
      coalesce((select ST_AsMVT(c, ${CLUSTERS_LAYER}, ${TILE_EXTENT}, 'geom') from cluster_rows c where c.geom is not null), ''::bytea)
      || coalesce((select ST_AsMVT(p, ${PLACES_LAYER}, ${TILE_EXTENT}, 'geom') from point_rows p where p.geom is not null), ''::bytea)
      as bytes
  `);
  const bytes = rows[0]?.bytes ?? null;
  return bytes === null ? Buffer.alloc(0) : Buffer.from(bytes);
};

/* -------------------------------------------------------------------------- */
/* Towns                                                                       */
/* -------------------------------------------------------------------------- */

/**
 * H5-156 / F-144: the places on the viewer's chosen lists wherever they are,
 * each with its town (`places.locality`), for the map's town chips. Only
 * through ids already past `resolveTierListFilter`; no list filter reads
 * nothing (the chips are about the viewer's own places, never every place on
 * earth). At most `cap` rows, in id order. Each carries its categories so the
 * chips' counts follow the map's kind chips.
 *
 * L8 (prod 57014, 2026-12-09): the read is driven from the lists, never from
 * `map_points`. The distinct place ids of the named lists come first (the
 * `(tier_list_id, ...)` index), then `places` is joined once by primary key.
 * A place is kept by the same rule the map draws by: the shared set
 * (`map_points`: active, approved, located) or the viewer's own located place
 * under review, and then the same {@link filterClauses} as the tiles.
 */
export const placeTownPoints = async (
  db: DbOrTx,
  ctx: Ctx,
  filters: MapPointFilters,
  cap: number,
): Promise<readonly MapTownPoint[]> => {
  const { tierListFilter } = filters;
  if (tierListFilter.kind !== "filter") return [];
  if (filters.visitStatus !== null && ctx.viewerId === null) return [];
  const viewerId = ctx.viewerId;
  const own =
    viewerId === null
      ? sql`false`
      : sql`(p.created_by = ${viewerId}::uuid and p.review_status <> 'approved')`;
  // The list filter is the driving set here, so it is not repeated as a
  // predicate on `src`.
  const where = filterClauses(viewerId, {
    ...filters,
    tierListFilter: { kind: "none" },
  });
  const { rows } = await db.execute<{
    id: string;
    lng: number | string;
    lat: number | string;
    town: string | null;
    primary_category: string | null;
    categories: string[] | null;
  }>(sql`
    with listed as materialized (
      select distinct tli.place_id
      from public.tier_list_items tli
      where tli.tier_list_id = any(${uuidArray(tierListFilter.ids)})
        and tli.place_id is not null
    ),
    src as (
      select p.id, p.primary_category as kind, p.categories, p.rating,
             p.locality, p.location
      from listed
      join public.places p on p.id = listed.place_id
      where p.is_active = true
        and p.location is not null
        and (p.review_status = 'approved' or ${own})
    )
    select src.id,
           ST_X(src.location::geometry) as lng,
           ST_Y(src.location::geometry) as lat,
           nullif(trim(src.locality), '') as town,
           src.kind as primary_category, src.categories
    from src
    ${where.length === 0 ? sql`` : sql`where ${sql.join(where, sql` and `)}`}
    order by src.id
    limit ${cap}
  `);
  return rows.map((row) => ({
    placeId: row.id,
    lng: Number(row.lng),
    lat: Number(row.lat),
    town: row.town,
    primaryCategory: row.primary_category,
    categories: row.categories ?? [],
  }));
};
