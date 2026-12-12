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
 * the index's rule (mapperf P2, L15, L17): greedy, best place first, a radius
 * of `clusterRadiusPxAt(z)` at the tile's zoom, a cluster at its members'
 * mean, and `count` exactly how many places it holds. Unfiltered tiles at
 * `MARKS_CLUSTER_MAX_ZOOM` (12) or below read that rule precomputed for the
 * whole world (`map_clusters`, `map_place_leaf`); filtered tiles and an
 * index not yet built run the rule live over the tile and a buffer, summed
 * into cells first. From z13 nothing clusters: every place is a point.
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
  MapKind,
  MapPlaceRank,
  MapTownPoint,
  PointPriority,
} from "@cellar-assistant/contracts";
import {
  areasTellApart,
  CLUSTER_NAMED_MAX,
  CLUSTERS_LAYER,
  clusterLeadOf,
  clusterRadiusPxAt,
  DOTS_KIND_PROP,
  DOTS_LAYER,
  MAP_KIND_CATEGORIES,
  MAP_KINDS,
  MAP_PIN_REACH_PX,
  MAP_TILE_PX,
  MARKS_CLUSTER_MAX_ZOOM,
  mapKindOf,
  PLACES_LAYER,
  pointPriorityOf,
  TILE_EXTENT,
  TILE_NAMED_POINTS_MAX,
} from "@cellar-assistant/contracts";
import { type SQL, sql } from "@cellar-assistant/db/orm";
import type { DbOrTx } from "./db.ts";
import { clusterLevel, type Level } from "./map-index.ts";
import {
  type Box,
  filterClauses,
  type MapPointFilters,
  MERCATOR_R,
  photoSql,
  pointsNearSql,
  pointsSql,
  textArray,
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

/**
 * The cluster radius in metres at a zoom (L17: `clusterRadiusPxAt` CSS px of
 * a 512 px tile; 0 from z13, where nothing clusters).
 */
export const clusterRadiusM = (z: number): number =>
  ((2 * MERCATOR_R) / 2 ** z) * (clusterRadiusPxAt(z) / MAP_TILE_PX);

/**
 * The MVT buffer in tile units at a zoom: a mark whose centre is within a
 * radius of the tile is encoded too, so a disc on the edge is drawn whole by
 * both tiles. Each mark still belongs to the one tile holding its centre.
 * At least a pin's reach, so a pin on the edge is drawn whole as well.
 */
const tileBufferAt = (z: number): number =>
  Math.ceil(
    (Math.max(clusterRadiusPxAt(z), MAP_PIN_REACH_PX) / MAP_TILE_PX) *
      TILE_EXTENT,
  );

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
  readonly prio: PointPriority;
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
      /** Only up to `CLUSTER_NAMED_MAX` places (L17). */
      readonly name: string | null;
      readonly band: number | null;
      readonly rank: number | null;
      readonly lead: MapKind | null;
      readonly area: string | null;
    };

/**
 * The tie-break both the index and the live path cluster in (best first):
 * rating, then rating count, then id. Never the name (F-9, C-6): an unrated
 * place's name compared in JS (UTF-16) and in the database (its collation)
 * orders differently, so the overlay and the index would pick different
 * best places for one mark. The id compares alike in both (lowercase hex).
 */
type Ordered = {
  readonly id: string;
  readonly name: string;
  readonly rating: number | null;
  readonly ratingCount: number;
};

export const compareOrder = (a: Ordered, b: Ordered): number => {
  if (a.rating !== b.rating) {
    if (a.rating === null) return 1;
    if (b.rating === null) return -1;
    return b.rating - a.rating;
  }
  if (a.ratingCount !== b.ratingCount) return b.ratingCount - a.ratingCount;
  return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
};

/** {@link compareOrder} in SQL over a row alias. */
const orderSql = (alias: string): SQL => {
  const a = sql.raw(`${alias}.`);
  return sql`${a}rating desc nulls last, ${a}rating_count desc, ${a}id asc`;
};

/** A ranked place, best first: band desc, then rank asc, then the order. */
type Ranked = Ordered & { readonly band: number; readonly rank: number };

const compareRanked = (a: Ranked, b: Ranked): number =>
  b.band - a.band || a.rank - b.rank || compareOrder(a, b);

/**
 * FR-8: whether the kind chips are the only filter, so the index's `kinds`
 * counts answer the tile at z ≤ 12.
 */
const isKindsOnly = (filters: MapPointFilters): boolean =>
  filters.kinds.length > 0 && isUnfiltered({ ...filters, kinds: [] });

/** Whether a tile is drawn with no filter at all (the index's own case). */
export const isUnfiltered = (filters: MapPointFilters): boolean =>
  filters.categories.length === 0 &&
  filters.kinds.length === 0 &&
  filters.minRating === null &&
  filters.tierListFilter.kind === "none" &&
  filters.visitStatus === null;

/**
 * One tile as MVT bytes (empty when it holds nothing). L17:
 *
 * - **z ≥ 13 (`MARKS_CLUSTER_MAX_ZOOM` + 1):** no clusters. Every place in
 *   the tile, filtered or not, is a point ({@link pointsTile}): the best
 *   `TILE_NAMED_POINTS_MAX` by priority, and every one of the viewer's own,
 *   as named `places` features; the rest as `dots` (FR-6).
 * - **z ≤ 12, unfiltered:** the cluster index (`map_clusters`, built by
 *   `MapIndexActor`), plus the viewer's overlay, live and small: their own
 *   unshared places folded into the nearest mark within the radius (else a
 *   pin of their own), and their ranks and bands.
 * - **z ≤ 12, filtered, or an index not built yet (L14):** the live path.
 *   The filtered places in the tile and a buffer around it, aggregated into
 *   small cells in SQL, then clustered here on the index's rule.
 */
export const placesTile = async (
  db: DbOrTx,
  ctx: Ctx,
  tile: TileAddress,
  filters: MapPointFilters,
): Promise<Buffer> => {
  const env = tileEnvelope(tile.z, tile.x, tile.y);
  const fromListId = tile.fromListId ?? fromListOf(filters.tierListFilter);
  if (tile.z > MARKS_CLUSTER_MAX_ZOOM) {
    return pointsTile(db, ctx, env, filters, fromListId);
  }
  let marks: readonly Mark[] | null = null;
  if (isUnfiltered(filters) || isKindsOnly(filters)) {
    marks = await indexMarks(db, ctx, tile, env, fromListId, filters.kinds);
  }
  if (marks === null) {
    marks = await liveMarks(db, ctx, tile, env, filters, fromListId);
  }
  return encodeTile(db, env, tileBufferAt(tile.z), withTellingAreas(marks));
};

/**
 * L20: a tile's cluster areas only where they tell its clusters apart. When
 * every cluster that carries an area carries the same one (the 20 "Chicago"
 * clusters at z12), none of them keeps it.
 */
const withTellingAreas = (marks: readonly Mark[]): readonly Mark[] => {
  const areas = marks.flatMap((m) => (m.kind === "cluster" ? [m.area] : []));
  if (areasTellApart(areas)) return marks;
  return marks.map((m) =>
    m.kind === "cluster" && m.area !== null ? { ...m, area: null } : m,
  );
};

/* -- points, from z13 -------------------------------------------------------- */

/**
 * A point's priority in SQL (`pointPriorityOf`): the viewer's ranked or
 * listed place, or their own, first; then rated; then the rest.
 */
const prioSql = (viewer: string | null): SQL =>
  sql`(case
    when rk.place_id is not null${viewer === null ? sql`` : sql` or pts.created_by = ${viewer}::uuid`} then 0
    when pts.rating is not null then 1
    else 2 end)`;

/**
 * L19 / F-28: a primary category's kind slot in SQL, as `mapKindSlotOf`:
 * its kind's index in `MAP_KINDS`, any other `_restaurant` food, else the
 * rest (`MAP_KINDS.length`). The slots are disjoint, so the order of the
 * arms only matters for the `_restaurant` fallback, which comes last.
 */
export const kindSlotSql = (kind: SQL): SQL => {
  const arms = MAP_KINDS.map(
    (k, slot) =>
      sql`when ${kind} = any(${textArray(MAP_KIND_CATEGORIES[k])}) then ${sql.raw(String(slot))}`,
  );
  return sql`(case ${sql.join(arms, sql` `)} when ${kind} like '%\\_restaurant' then ${sql.raw(String(MAP_KINDS.indexOf("food")))} else ${sql.raw(String(MAP_KINDS.length))} end)`;
};

/**
 * L17 / FR-6: every place in the tile (half-open), in one statement. The
 * best `TILE_NAMED_POINTS_MAX` by priority (then rating, rating count, id)
 * and every place of priority 0 are `places` features with their full
 * properties, band 0 carrying its rank (FR-2); every other place is a point
 * of the `dots` layer, one MultiPoint per kind slot present, carrying
 * `DOTS_KIND_PROP` (L19), repeated points kept. Nothing past the tile is
 * read, and every place is drawn by exactly one tile.
 */
const pointsTile = async (
  db: DbOrTx,
  ctx: Ctx,
  env: TileEnvelope,
  filters: MapPointFilters,
  fromListId: string | null,
): Promise<Buffer> => {
  const points = pointsSql(
    ctx.viewerId,
    box3857(env.xmin, env.ymin, env.xmax, env.ymax),
    filters,
  );
  if (points === null) return Buffer.alloc(0);
  const viewer = ctx.viewerId;
  const envelope = sql`ST_MakeEnvelope(${env.xmin}::float8, ${env.ymin}::float8, ${env.xmax}::float8, ${env.ymax}::float8, 3857)`;
  const buffer = tileBufferAt(MARKS_CLUSTER_MAX_ZOOM + 1);
  const geom = (alias: string, clip: number) =>
    sql`ST_AsMVTGeom(ST_SetSRID(ST_MakePoint(${sql.raw(alias)}.x, ${sql.raw(alias)}.y), 3857), ${envelope}, ${TILE_EXTENT}, ${clip}, false)`;
  const { rows } = await db.execute<{ bytes: Buffer | Uint8Array | null }>(sql`
    with pts as materialized (select * from ${points} pts),
    ranks as materialized (select * from ${ranksSql(viewer, fromListId)} rk),
    ordered as materialized (
      select pts.id, pts.name, pts.kind, pts.rating::float8 as rating,
             pts.rating_count, pts.review_status, pts.x, pts.y,
             ${viewer === null ? sql`false` : sql`coalesce(pts.created_by = ${viewer}::uuid, false)`} as mine,
             rk.rank, rk.band, ${prioSql(viewer)} as prio,
             row_number() over (
               order by ${prioSql(viewer)}, ${orderSql("pts")}
             ) as rn
      from pts
      left join ranks rk on rk.place_id = pts.id
    ),
    named as (
      select o.id::text as id, o.name, o.kind, o.band, o.rank, o.rating,
             o.rating_count as "ratingCount",
             ${photoSql(sql`o.id`)}::text as "photoId",
             o.mine, o.review_status as "reviewStatus", o.prio,
             ${geom("o", buffer)} as geom
      from ordered o
      where o.prio = 0 or o.rn <= ${TILE_NAMED_POINTS_MAX}
      order by o.rn
    ),
    dots as (
      -- Tile coordinates written here, not by ST_AsMVTGeom: it drops a
      -- MultiPoint's repeated points, and places that share a spot (one
      -- building) would vanish from the tile and its counts.
      select d.k as ${sql.raw(`"${DOTS_KIND_PROP}"`)},
             ST_Collect(ST_MakePoint(d.px, d.py) order by d.py, d.px) as geom
      from (
        select ${kindSlotSql(sql`o.kind`)} as k,
               round((o.x - ${env.xmin}::float8) * ${TILE_EXTENT} / (${env.xmax}::float8 - ${env.xmin}::float8)) as px,
               round((${env.ymax}::float8 - o.y) * ${TILE_EXTENT} / (${env.ymax}::float8 - ${env.ymin}::float8)) as py
        from ordered o
        where not (o.prio = 0 or o.rn <= ${TILE_NAMED_POINTS_MAX})
      ) d
      group by d.k
      order by d.k
    )
    select
      coalesce((select ST_AsMVT(n, ${PLACES_LAYER}, ${TILE_EXTENT}, 'geom') from named n where n.geom is not null), ''::bytea)
      || coalesce((select ST_AsMVT(d, ${DOTS_LAYER}, ${TILE_EXTENT}, 'geom') from dots d where d.geom is not null), ''::bytea)
      as bytes
  `);
  const bytes = rows[0]?.bytes ?? null;
  return bytes === null ? Buffer.alloc(0) : Buffer.from(bytes);
};

/* -- the index path --------------------------------------------------------- */

/**
 * The zoom the index's leaves (`map_place_leaf.leaf_id`) are marks of: the
 * deepest zoom `map_clusters` holds (L17: z12).
 */
const INDEX_LEAF_ZOOM = MARKS_CLUSTER_MAX_ZOOM;

/** The 0-based `MAP_KINDS` slots of `kinds`, as a Postgres int array. */
const slotArray = (kinds: readonly MapKind[]): SQL =>
  sql`${`{${kinds.map((kind) => MAP_KINDS.indexOf(kind)).join(",")}}`}::int[]`;

/**
 * C2-7: `walk(mark, at, z)` descends from each mark in the tile whose chosen
 * slots sum to exactly 1, through the one child per level that holds a place
 * of those slots, to its leaf at {@link INDEX_LEAF_ZOOM}. A filtered count of
 * 1 leaves one such path, so this is at most 12 lookups by
 * `map_clusters_children_key` per mark. Empty without the chips.
 */
const soleWalkSql = (z: number, kinds: readonly MapKind[]): SQL => {
  if (kinds.length === 0) {
    return sql`walk as (
      select null::bigint as mark, null::bigint as at, null::int as z where false
    )`;
  }
  const slots = slotArray(kinds);
  const chosen = (column: SQL) =>
    sql`(select coalesce(sum(${column}[s + 1]), 0) from unnest(${slots}) s)`;
  return sql`walk as (
    select m.id as mark, m.id as at, ${z}::int as z
    from marks m
    where ${chosen(sql`m.kinds`)} = 1
    union all
    select w.mark, c.id, w.z + 1
    from walk w
    join public.map_clusters c on c.z = w.z + 1 and c.parent_id = w.at
    where w.z < ${INDEX_LEAF_ZOOM}::int and ${chosen(sql`c.kinds`)} > 0
  )`;
};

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
    /** Places per `MAP_KINDS` slot, the rest last (L18, FR-8). */
    kinds: number[] | null;
    area: string | null;
  }[];
  /**
   * C2-7: under the kind chips, the one place of a mark whose filtered count
   * is 1, found by walking down the index along the slots that hold it.
   */
  sole: {
    mark: string;
    id: string;
    x: number;
    y: number;
    name: string | null;
    kind: string | null;
    rating: number | null;
    rating_count: number | null;
    mine: boolean | null;
  }[];
  /** `kinds` summed over every place (the z0 marks), for a mark's `lead` (L21). */
  all_kinds: number[] | null;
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
    kind: string | null;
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
  kinds: readonly MapKind[],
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
  // The neighbouring tiles a mark in `markBox` may belong to.
  const reach = Math.ceil((2 * r) / env.width);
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
      select c.id, c.x, c.y, c.n, c.best_id, c.kinds, c.area
      from public.map_clusters c
      where c.z = ${z}::smallint
        and c.tx between ${x - reach}::int and ${x + reach}::int
        and c.ty between ${y - reach}::int and ${y + reach}::int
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
    ${soleWalkSql(z, kinds)},
    chain as (
      select rk.place_id, l.leaf_id as mark, ${INDEX_LEAF_ZOOM}::int as z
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
      (select json_agg(t.s order by t.i) from (
         select k.i, sum(k.v)::float8 as s
         from public.map_clusters c0,
              unnest(c0.kinds) with ordinality as k(v, i)
         where c0.z = 0
         group by k.i
       ) t) as all_kinds,
      (select coalesce(json_agg(json_build_object(
          'id', m.id::text, 'x', m.x, 'y', m.y, 'n', m.n,
          'best_id', m.best_id, 'name', p.name, 'kind', p.primary_category,
          'rating', p.rating::float8,
          'rating_count', coalesce(p.review_count, 0)::int,
          'mine', ${viewer === null ? sql`false` : sql`coalesce(p.created_by = ${viewer}::uuid, false)`},
          'kinds', m.kinds, 'area', m.area
        )), '[]'::json)
       from marks m left join public.places p on p.id = m.best_id) as marks,
      (select coalesce(json_agg(json_build_object(
          'mark', w.mark::text, 'id', p.id, 'x', l.x, 'y', l.y, 'name', p.name,
          'kind', p.primary_category, 'rating', p.rating::float8,
          'rating_count', coalesce(p.review_count, 0)::int,
          'mine', ${viewer === null ? sql`false` : sql`coalesce(p.created_by = ${viewer}::uuid, false)`}
        )), '[]'::json)
       from walk w
       join public.map_place_leaf l on l.leaf_id = w.at
       join public.places p on p.id = l.place_id
       where w.z = ${INDEX_LEAF_ZOOM}::int
         and l.kind = any(${slotArray(kinds)})) as sole,
      (select coalesce(json_agg(json_build_object(
          'id', o.id, 'x', ST_X(o.g), 'y', ST_Y(o.g), 'name', o.name,
          'kind', o.kind, 'rating', o.rating, 'rating_count', o.rating_count,
          'review_status', o.review_status
        )), '[]'::json) from own o) as own,
      (select coalesce(json_agg(json_build_object(
          'place_id', rk.place_id, 'mark', ch.mark::text, 'rank', rk.rank,
          'kind', p.primary_category,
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
  return overlay(tile, env, read, kinds);
};

type Building = {
  x: number;
  y: number;
  id: string;
  n: number;
  best: Ordered;
  pin: Pin | null;
  /** Whether `best` passes the kind chips, so the mark may carry its name. */
  named: boolean;
  ranked: Ranked | null;
  band: number | null;
  lead: MapKind | null;
  area: string | null;
};

/** The index's marks plus the viewer's own places and ranks → marks to draw. */
const overlay = (
  tile: TileAddress,
  env: TileEnvelope,
  read: IndexRead,
  kinds: readonly MapKind[],
): readonly Mark[] => {
  const r = clusterRadiusM(tile.z);
  // FR-8: with the kind chips, a mark counts only its places of those kinds
  // (its `kinds` slots), at its own position; a mark with none is not drawn.
  const slots = kinds.map((kind) => MAP_KINDS.indexOf(kind));
  const passes = (category: string | null): boolean => {
    if (kinds.length === 0) return true;
    const kind = mapKindOf(category);
    return kind !== null && kinds.includes(kind);
  };
  const soleOf = new Map(read.sole.map((place) => [place.mark, place]));
  const marks = new Map<string, Building>();
  for (const m of read.marks) {
    const n =
      kinds.length === 0
        ? m.n
        : slots.reduce((sum, i) => sum + (m.kinds?.[i] ?? 0), 0);
    if (n === 0) continue;
    const best: Ordered = {
      id: m.best_id,
      name: m.name ?? "",
      rating: m.rating,
      ratingCount: m.rating_count ?? 0,
    };
    const mine = m.mine ?? false;
    // C2-7: a chip-filtered mark of one place draws as that place's pin, at
    // the place, not as a cluster of "1" named for a place the chip hides.
    const sole = kinds.length > 0 && n === 1 ? soleOf.get(m.id) : undefined;
    if (sole !== undefined && sole.name !== null) {
      const soleMine = sole.mine ?? false;
      marks.set(m.id, {
        x: sole.x,
        y: sole.y,
        id: `${tile.z}/${m.id}`,
        n: 1,
        best: {
          id: sole.id,
          name: sole.name,
          rating: sole.rating,
          ratingCount: sole.rating_count ?? 0,
        },
        named: true,
        pin: {
          id: sole.id,
          name: sole.name,
          kind: sole.kind,
          band: null,
          rank: null,
          rating: sole.rating,
          ratingCount: sole.rating_count ?? 0,
          mine: soleMine,
          reviewStatus: "approved",
          prio: pointPriorityOf({
            listed: false,
            mine: soleMine,
            rating: sole.rating,
          }),
        },
        ranked: null,
        band: null,
        lead: null,
        area: m.area,
      });
      continue;
    }
    marks.set(m.id, {
      x: m.x,
      y: m.y,
      id: `${tile.z}/${m.id}`,
      n,
      best,
      named: passes(m.kind),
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
              mine,
              reviewStatus: "approved",
              prio: pointPriorityOf({ listed: false, mine, rating: m.rating }),
            }
          : null,
      ranked: null,
      band: null,
      // L20/L21: "mostly coffee" when coffee is at least half the mark and
      // twice its share of all places, only unfiltered (a chip already says
      // the kind).
      lead:
        kinds.length === 0 &&
        m.n > 1 &&
        m.kinds !== null &&
        read.all_kinds !== null
          ? (clusterLeadOf(m.kinds, read.all_kinds) ?? null)
          : null,
      area: m.area,
    });
  }
  const rankOf = new Map(read.ranked.map((row) => [row.place_id, row]));
  const addRank = (mark: Building, placeId: string): void => {
    const row = rankOf.get(placeId);
    if (row === undefined || !passes(row.kind)) return;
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
    if (!passes(place.kind)) continue;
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
      if (d < nearestD) {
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
          prio: 0,
        },
        named: true,
        ranked: null,
        band: null,
        lead: null,
        area: null,
      };
      addRank(mark, place.id);
      marks.set(mark.id, mark);
      continue;
    }
    nearest.n += 1;
    nearest.pin = null;
    if (!nearest.named || compareOrder(ordered, nearest.best) < 0) {
      nearest.best = ordered;
      nearest.named = true;
    }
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
    const ranked = mark.ranked;
    return {
      kind: "pin",
      x: mark.x,
      y: mark.y,
      pin: {
        ...mark.pin,
        band: ranked?.band ?? null,
        rank: ranked?.rank ?? null,
        prio: ranked === null ? mark.pin.prio : 0,
      },
    };
  }
  // L17: a cluster of up to CLUSTER_NAMED_MAX places names its best place:
  // the viewer's best-ranked, else the index's best (top rated, else nearest
  // the centre). A bigger one carries its count, `lead` and `area` only.
  // Band and rank are the viewer's best, band 0 included (FR-2).
  return {
    kind: "cluster",
    x: mark.x,
    y: mark.y,
    id: mark.id,
    count: mark.n,
    name:
      mark.n <= CLUSTER_NAMED_MAX
        ? (mark.ranked?.name ?? (mark.named ? mark.best.name : null))
        : null,
    band: mark.band,
    rank: mark.ranked?.rank ?? null,
    lead: mark.lead,
    area: mark.area,
  };
};

/* -- the live path ---------------------------------------------------------- */

/**
 * How far past the tile the live path reads, in radii. A mark's centre and
 * membership depend on places a little beyond the radius, so two tiles that
 * each read less disagree about a mark on their shared edge.
 */
const LIVE_REACH_RADII = 2;

/**
 * The live path's cells, per radius: places are summed into square cells
 * this many to a radius before they are clustered (FR-4, F-6). The rule
 * clusters at one radius, so a cell an eighth of it moves a mark's centre
 * by at most a sixteenth of the radius, and the database returns hundreds
 * of cells instead of every place in a dense box.
 */
const LIVE_CELLS_PER_RADIUS = 8;

/** A cell, or one of the viewer's ranked or own places kept whole. */
type LiveItem = {
  /** The sums of the item's places' positions, and how many. */
  sx: number;
  sy: number;
  n: number;
  /** The item's best place (by the order). */
  best_id: string;
  name: string;
  kind: string | null;
  rating: number | string | null;
  rating_count: number;
  mine: boolean;
  review_status: string;
  /** The best place's own position (a lone place keeps it exactly). */
  x: number;
  y: number;
  rank: number | null;
  band: number | null;
};

/**
 * The filtered places in the tile and two radii around it, clustered here on
 * the index's rule (best first, a radius at the tile's zoom, a mark at its
 * places' mean). The database sums them into cells first (F-6, FR-4): the
 * viewer's ranked and own places are kept whole, so their rank, band and
 * pin are exact.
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
  const r = clusterRadiusM(z);
  const reach = LIVE_REACH_RADII * r;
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
  const cell = r / LIVE_CELLS_PER_RADIUS;
  const mine =
    viewer === null
      ? sql`false`
      : sql`coalesce(pts.created_by = ${viewer}::uuid, false)`;
  const { rows: raw } = await db.execute<LiveItem>(sql`
    with pts as materialized (select * from ${points} pts),
    ranks as materialized (select * from ${ranksSql(viewer, fromListId)} rk),
    rows as materialized (
      select pts.id, pts.name, pts.kind, pts.rating, pts.rating_count,
             pts.review_status, pts.x, pts.y, ${mine} as mine,
             rk.rank, rk.band,
             (rk.place_id is not null or pts.unshared) as whole,
             floor(pts.x / ${cell}::float8)::bigint as cx,
             floor(pts.y / ${cell}::float8)::bigint as cy
      from pts
      left join ranks rk on rk.place_id = pts.id
    ),
    -- One window pass per cell: its count, its centroid sums and its best
    -- place, with no join back to rows (a CTE the planner sizes at a row
    -- or two, so a join nested-looped cells × rows: 5 s at Tokyo z9).
    cells as (
      select * from (
        select rw.*,
               row_number() over best as k,
               count(*) over cell as n,
               sum(rw.x) over cell as sx,
               sum(rw.y) over cell as sy
        from rows rw
        where not rw.whole
        window cell as (partition by rw.cx, rw.cy),
               best as (partition by rw.cx, rw.cy order by ${orderSql("rw")})
      ) t
      where t.k = 1
    ),
    items as (
      select c.n::int, c.sx, c.sy, c.id as best_id, c.name, c.kind, c.rating,
             c.rating_count, c.mine, c.review_status, c.x, c.y,
             null::int as rank, null::int as band
      from cells c
      union all
      select 1, w.x, w.y, w.id, w.name, w.kind, w.rating, w.rating_count,
             w.mine, w.review_status, w.x, w.y, w.rank, w.band
      from rows w
      where w.whole
    )
    select i.best_id::text as best_id, i.n, i.sx, i.sy, i.name, i.kind,
           i.rating::float8 as rating, i.rating_count, i.mine,
           i.review_status, i.x, i.y, i.rank, i.band
    from items i
  `);
  const items = raw.map((row) => ({
    ...row,
    n: Number(row.n),
    sx: Number(row.sx),
    sy: Number(row.sy),
    rating: row.rating === null ? null : Number(row.rating),
    rank: row.rank === null ? null : Number(row.rank),
    band: row.band === null ? null : Number(row.band),
  }));
  const orderedOf = (item: (typeof items)[number]): Ordered => ({
    id: item.best_id,
    name: item.name,
    rating: item.rating,
    ratingCount: item.rating_count,
  });
  items.sort((a, b) => compareOrder(orderedOf(a), orderedOf(b)));
  const level: Level = {
    count: items.length,
    sx: Float64Array.from(items, (item) => item.sx),
    sy: Float64Array.from(items, (item) => item.sy),
    n: Int32Array.from(items, (item) => item.n),
    best: Int32Array.from(items, (_, i) => i),
  };
  const { marks: folded, parent } = clusterLevel(level, r);
  // Each mark's best ranked item and best band, from the items it holds.
  const ranked: (Ranked | null)[] = new Array(folded.count).fill(null);
  const bands: (number | null)[] = new Array(folded.count).fill(null);
  items.forEach((item, i) => {
    if (item.band === null || item.rank === null) return;
    const m = parent[i] ?? -1;
    if (m < 0) return;
    const mark: Ranked = {
      ...orderedOf(item),
      band: item.band,
      rank: item.rank,
    };
    const held = ranked[m] ?? null;
    if (held === null || compareRanked(mark, held) < 0) ranked[m] = mark;
    bands[m] = Math.max(bands[m] ?? item.band, item.band);
  });
  // C2-8 (L17, as the index's `pickBestAndArea`): a mark with no rated place
  // is named for the place nearest its centre, not for the seed's order (most
  // reviewed, then lowest id). A cell stands for its places by its own best,
  // and a cell is a fraction of the radius, so this is that place's nearest.
  const named = Int32Array.from(folded.best);
  const nearest = new Float64Array(folded.count).fill(Number.POSITIVE_INFINITY);
  items.forEach((item, i) => {
    const m = parent[i] ?? -1;
    if (m < 0) return;
    if (items[folded.best[m] ?? 0]?.rating != null) return;
    const n = folded.n[m] ?? 1;
    const dx = item.x - (folded.sx[m] ?? 0) / n;
    const dy = item.y - (folded.sy[m] ?? 0) / n;
    const d = dx * dx + dy * dy;
    if (d < (nearest[m] ?? 0)) {
      nearest[m] = d;
      named[m] = i;
    }
  });
  const marks: Mark[] = [];
  for (let m = 0; m < folded.count; m += 1) {
    const n = folded.n[m] ?? 0;
    const x = (folded.sx[m] ?? 0) / n;
    const y = (folded.sy[m] ?? 0) / n;
    if (!nearTile(env, x, y, r)) continue;
    const best = items[folded.best[m] ?? 0];
    if (best === undefined) continue;
    const held = ranked[m] ?? null;
    if (n === 1) {
      // A lone place keeps its own coordinates, exactly.
      marks.push({
        kind: "pin",
        x: best.x,
        y: best.y,
        pin: {
          id: best.best_id,
          name: best.name,
          kind: best.kind,
          band: best.band,
          rank: best.rank,
          rating: best.rating,
          ratingCount: best.rating_count,
          mine: best.mine,
          reviewStatus: best.review_status,
          prio: pointPriorityOf({
            listed: best.rank !== null,
            mine: best.mine,
            rating: best.rating,
          }),
        },
      });
      continue;
    }
    marks.push({
      kind: "cluster",
      x,
      y,
      id: `${z}/p/${best.best_id}`,
      count: n,
      name:
        n <= CLUSTER_NAMED_MAX
          ? (held?.name ?? items[named[m] ?? 0]?.name ?? best.name)
          : null,
      band: bands[m] ?? null,
      rank: held?.rank ?? null,
      lead: null,
      area: null,
    });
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
  buffer: number,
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
            lead: mark.lead,
            area: mark.area,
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
    sql`ST_AsMVTGeom(ST_SetSRID(ST_MakePoint(${sql.raw(alias)}.x, ${sql.raw(alias)}.y), 3857), ${envelope}, ${TILE_EXTENT}, ${buffer}, false)`;
  const { rows } = await db.execute<{ bytes: Buffer | Uint8Array | null }>(sql`
    with c as (
      select * from json_to_recordset(${JSON.stringify(clusters)}::json) as t(
        id text, count int, name text, band int, rank int, lead text,
        area text, x float8, y float8)
    ),
    p as (
      select * from json_to_recordset(${JSON.stringify(pins)}::json) as t(
        id text, name text, kind text, band int, rank int, rating float8,
        "ratingCount" int, mine boolean, "reviewStatus" text, prio int,
        x float8, y float8)
    ),
    cluster_rows as (
      select c.id, c.count, c.name, c.band, c.rank, c.lead, c.area,
             ${geom("c")} as geom
      from c
    ),
    point_rows as (
      select p.id, p.name, p.kind, p.band, p.rank, p.rating, p."ratingCount",
             ${photoSql(sql`p.id::uuid`)}::text as "photoId",
             p.mine, p."reviewStatus", p.prio, ${geom("p")} as geom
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
