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
 * behind it (DSB-14's "counts that match clusters"). Here a tile at
 * `CLUSTER_MAX_ZOOM` or below is cut into an 8 × 8 grid; a cell holding two or
 * more places is one cluster whose `count` is exactly how many it holds, and
 * a cell holding one draws that place. Every place belongs to one tile and
 * one cell, so the counts add up across tiles too. The viewer's own places
 * under review cluster like any other (F-210): drawn apart from the grid,
 * they sat on the discs and hid their counts.
 *
 * Marks don't overlap (F-207): a disc sits at its places' mean but held a
 * disc's radius inside its cell, so two discs never touch, and a cell's lone
 * place that a disc would cover is counted in the nearest such disc instead
 * of drawn as a pin. That disc may be in the next tile, so a clustered tile
 * reads a two-cell ring around itself and both tiles reach the same answer.
 * Each place is still drawn exactly once, as a pin or in one disc's count;
 * a tile's marks can then count a place just over its edge, while "In view"
 * counts each place in the box it stands in.
 */
import type {
  Ctx,
  MapBounds,
  MapPlace,
  MapPlaceRank,
  MapTownPoint,
  PlaceReviewStatus,
  VisitStatusFilter,
} from "@cellar-assistant/contracts";
import {
  CLUSTER_CELL,
  CLUSTER_MAX_ZOOM,
  CLUSTERS_LAYER,
  isPlaceReviewStatus,
  MAP_DISC_RADIUS_PX,
  MAP_PIN_REACH_PX,
  MAP_TILE_PX,
  PLACES_LAYER,
  TILE_EXTENT,
} from "@cellar-assistant/contracts";
import { type SQL, sql } from "@cellar-assistant/db/orm";
import type { DbOrTx } from "./db.ts";
import type { TierListFilter } from "./tier-list-visibility.ts";

export type MapPointFilters = {
  readonly categories: readonly string[];
  readonly minRating: number | null;
  /** Already through `resolveTierListFilter` — never a raw client array. */
  readonly tierListFilter: TierListFilter;
  readonly visitStatus: VisitStatusFilter | null;
};

/** A box in some SRID, half-open on its east and north edges. */
type Box = {
  readonly srid: 4326 | 3857;
  readonly xmin: SQL;
  readonly ymin: SQL;
  readonly xmax: SQL;
  readonly ymax: SQL;
};

const quote = (value: string): string =>
  `"${value.replace(/\\/g, "\\\\").replace(/"/g, '\\"')}"`;

const textArray = (values: readonly string[]) =>
  sql`${`{${values.map(quote).join(",")}}`}::text[]`;

const uuidArray = (ids: readonly string[]) =>
  sql`${`{${ids.join(",")}}`}::uuid[]`;

/**
 * The filters' predicates over a row `src` with `id`, `kind`, `categories` and
 * `rating`: the same for the tiles, In view and the towns, so a place is in one
 * exactly when it is in the others.
 */
const filterClauses = (
  viewerId: string | null,
  filters: MapPointFilters,
): SQL[] => {
  const where: SQL[] = [];
  if (filters.categories.length > 0) {
    const cats = textArray(filters.categories);
    where.push(sql`(src.kind = any(${cats}) or src.categories && ${cats})`);
  }
  if (filters.minRating !== null) {
    where.push(sql`src.rating >= ${filters.minRating}::float8`);
  }
  if (filters.tierListFilter.kind === "filter") {
    where.push(sql`src.id in (
      select tli.place_id from public.tier_list_items tli
      where tli.tier_list_id = any(${uuidArray(filters.tierListFilter.ids)})
        and tli.place_id is not null
    )`);
  }
  if (filters.visitStatus !== null && viewerId !== null) {
    // F-77 (FR-11): "visited" is what Me's places count counts
    // (`UserActor.counts`): marked visited, or named on one of your check-ins.
    const visited = sql`(exists (
      select 1 from public.user_place_interactions upi
      where upi.place_id = src.id
        and upi.user_id = ${viewerId}::uuid
        and upi.is_visited = true
    ) or exists (
      select 1 from public.check_ins k
      where k.place_id = src.id
        and k.user_id = ${viewerId}::uuid
    ))`;
    where.push(
      filters.visitStatus === "visited" ? visited : sql`not ${visited}`,
    );
  }
  return where;
};

/**
 * Every place the viewer may see in `box` under `filters`, as a subquery with
 * `id`, `name`, `kind`, `rating`, `rating_count`, `created_by`,
 * `review_status`, `unshared`, `x`, `y` (the point in the box's SRID).
 *
 * Returns `null` when the answer is empty without asking (a denied tier-list
 * filter, a visit filter with no viewer).
 */
const pointsSql = (
  viewerId: string | null,
  box: Box,
  filters: MapPointFilters,
): SQL | null => {
  if (filters.tierListFilter.kind === "empty") return null;
  if (filters.visitStatus !== null && viewerId === null) return null;

  // The 4326 envelope the gist index on `places.location` can use. For a
  // 3857 box it is the transformed tile, which holds every point the exact
  // test below keeps. There is no whole-world read: the towns drive from the
  // lists instead (placeTownPoints, L8).
  const envelope = sql`ST_Transform(ST_MakeEnvelope(${box.xmin}, ${box.ymin}, ${box.xmax}, ${box.ymax}, ${sql.raw(String(box.srid))}), 4326)::geography`;
  const near = (column: SQL) => sql`${column} && ${envelope}`;

  const own =
    viewerId === null
      ? sql``
      : sql`
        union all
        select p.id, p.name, p.location, p.primary_category as kind,
               p.categories, p.rating,
               coalesce(p.review_count, 0)::int as rating_count,
               p.created_by, p.review_status::text as review_status,
               true as unshared
        from public.places p
        where p.created_by = ${viewerId}::uuid
          and p.review_status <> 'approved'
          and p.is_active = true
          and p.location is not null
          and ${near(sql`p.location`)}`;

  const where: SQL[] = [
    sql`src.x >= ${box.xmin}`,
    sql`src.x < ${box.xmax}`,
    sql`src.y >= ${box.ymin}`,
    sql`src.y < ${box.ymax}`,
    ...filterClauses(viewerId, filters),
  ];

  const point =
    box.srid === 4326
      ? sql`s.location::geometry`
      : sql`ST_Transform(s.location::geometry, 3857)`;

  return sql`(
    select src.* from (
      select s.id, s.name, s.kind, s.categories, s.rating, s.rating_count,
             s.created_by, s.review_status, s.unshared,
             ST_X(${point}) as x, ST_Y(${point}) as y
      from (
        select mp.id, mp.name, mp.location, mp.kind, mp.categories,
               mp.rating, mp.rating_count, mp.created_by,
               'approved'::text as review_status, false as unshared
        from public.map_points mp
        where ${near(sql`mp.location`)}
        ${own}
      ) s
    ) src
    where ${sql.join(where, sql` and `)}
  )`;
};

/** The viewer's best band for a place, across the tier lists they created. */
const bandSql = (viewerId: string | null, placeId: SQL): SQL =>
  viewerId === null
    ? sql`null::int`
    : sql`(
        select max(tli.band)::int
        from public.tier_list_items tli
        join public.tier_lists tl on tl.id = tli.tier_list_id
        where tli.place_id = ${placeId}
          and tl.created_by_id = ${viewerId}::uuid
      )`;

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

/** `map_points.photo_id`'s rule, for a place that may be the viewer's own. */
const photoSql = (placeId: SQL): SQL => sql`(
  select pgp.storage_file_id
  from public.place_google_photos pgp
  where pgp.place_id = ${placeId} and pgp.storage_file_id is not null
  order by pgp.display_order asc, pgp.created_at asc
  limit 1
)`;

/* -------------------------------------------------------------------------- */
/* Tiles                                                                       */
/* -------------------------------------------------------------------------- */

/*
 * Marks never overlap at a clustered zoom (F-207, H5-188). The sizes are the
 * ones the client draws (`MAP_PIN_SIZE`, H5-197), in CSS px on a tile MapLibre
 * draws `MAP_TILE_PX` across.
 */
/** A cluster cell's side on screen: 64 px. */
const CELL_PX = (MAP_TILE_PX * CLUSTER_CELL) / TILE_EXTENT;
/** Half a cluster disc. */
const DISC_RADIUS_PX = MAP_DISC_RADIUS_PX;
/** The largest pin's reach from its coordinate (photo plus its chip's foot). */
const PIN_REACH_PX = MAP_PIN_REACH_PX;
/**
 * A disc's centre stays this far inside its cell, so the discs of two
 * neighbouring cells are at least twice this apart and never touch.
 */
const DISC_MARGIN_PX = DISC_RADIUS_PX + 1;
/** A lone place nearer a disc's centre than this joins that disc. */
const ABSORB_PX = DISC_RADIUS_PX + PIN_REACH_PX;
/**
 * How many cells around itself a clustered tile reads. A disc reaches only
 * its eight neighbouring cells (ABSORB_PX < CELL_PX + DISC_MARGIN_PX), and a
 * place one cell out may be nearer a disc two cells out, so two cells give
 * both tiles the same answer for a place on their shared edge.
 */
const RING_CELLS = 2;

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

/** One tile as MVT bytes (empty when it holds nothing). */
export const placesTile = async (
  db: DbOrTx,
  ctx: Ctx,
  tile: TileAddress,
  filters: MapPointFilters,
): Promise<Buffer> => {
  const { z, x, y } = tile;
  const env = sql`ST_TileEnvelope(${z}::int, ${x}::int, ${y}::int)`;
  const clusters = z <= CLUSTER_MAX_ZOOM;
  const cells = TILE_EXTENT / CLUSTER_CELL;
  // A cell's side and a screen pixel, in EPSG:3857 metres at this zoom.
  const cell = sql`((ST_XMax(${env}) - ST_XMin(${env})) / ${cells})`;
  const px = sql`(${cell} / ${CELL_PX})`;
  // A clustered tile reads a ring of cells around itself (RING_CELLS).
  const ring = clusters ? sql`(${cell} * ${RING_CELLS})` : sql`0`;
  const box: Box = {
    srid: 3857,
    xmin: sql`(ST_XMin(${env}) - ${ring})`,
    ymin: sql`(ST_YMin(${env}) - ${ring})`,
    xmax: sql`(ST_XMax(${env}) + ${ring})`,
    ymax: sql`(ST_YMax(${env}) + ${ring})`,
  };
  const points = pointsSql(ctx.viewerId, box, filters);
  if (points === null) return Buffer.alloc(0);

  const viewer = ctx.viewerId;
  // The tile's own half-open box; the ring outside it is read, never drawn.
  const inside = sql`(pts.x >= ST_XMin(${env}) and pts.x < ST_XMax(${env})
    and pts.y >= ST_YMin(${env}) and pts.y < ST_YMax(${env}))`;
  // Tile-local cell, y counted from the north: 0..cells-1 inside the tile,
  // negative or past it in the ring. The grid is the same in every tile at
  // this zoom, so a ring cell is the neighbour's own cell.
  const rawX = sql`floor((pts.x - ST_XMin(${env})) / ${cell})::int`;
  const rawY = sql`floor((ST_YMax(${env}) - pts.y) / ${cell})::int`;
  const clampCell = (raw: SQL) =>
    sql`case when ${inside} then least(${cells - 1}, greatest(0, ${raw})) else ${raw} end`;
  const mvtGeom = (geom: SQL) =>
    sql`ST_AsMVTGeom(${geom}, ${env}, ${TILE_EXTENT}, 0, false)`;
  // A cell's west and north edges.
  const westOf = (cx: SQL) => sql`(ST_XMin(${env}) + ${cx} * ${cell})`;
  const northOf = (cy: SQL) => sql`(ST_YMax(${env}) - ${cy} * ${cell})`;
  const margin = sql`(${DISC_MARGIN_PX} * ${px})`;

  const { rows } = await db.execute<{ bytes: Buffer | Uint8Array | null }>(sql`
    with pts as materialized (
      select pts.*,
             ${clusters ? clampCell(rawX) : sql`0`} as cx,
             ${clusters ? clampCell(rawY) : sql`0`} as cy,
             ${inside} as inside
      from ${points} pts
    ),
    ranks as materialized (
      select * from ${ranksSql(viewer, tile.fromListId ?? fromListOf(filters.tierListFilter))} rk
    ),
    cell_counts as (
      select cx, cy, count(*)::int as n, avg(x) as ax, avg(y) as ay
      from pts
      group by cx, cy
    ),
    -- A cell of two or more is a disc at its places' mean, held DISC_MARGIN_PX
    -- inside the cell so neighbouring discs never touch.
    discs as materialized (
      select cc.cx, cc.cy,
             least(greatest(cc.ax, ${westOf(sql`cc.cx`)} + ${margin}),
                   ${westOf(sql`cc.cx`)} + ${cell} - ${margin}) as dx,
             least(greatest(cc.ay, ${northOf(sql`cc.cy`)} - ${cell} + ${margin}),
                   ${northOf(sql`cc.cy`)} - ${margin}) as dy
      from cell_counts cc
      where ${clusters ? sql`cc.n >= 2` : sql`false`}
    ),
    -- A cell's lone place that a disc would cover joins the nearest such disc
    -- (ties to the northmost, then westmost cell, the same in every tile).
    absorbed as (
      select pts.id, d.cx, d.cy
      from pts
      join cell_counts cc on cc.cx = pts.cx and cc.cy = pts.cy and cc.n = 1
      cross join lateral (
        select d.cx, d.cy
        from discs d
        where d.cx between pts.cx - 1 and pts.cx + 1
          and d.cy between pts.cy - 1 and pts.cy + 1
          and (pts.x - d.dx) ^ 2 + (pts.y - d.dy) ^ 2 < (${ABSORB_PX} * ${px}) ^ 2
        order by (pts.x - d.dx) ^ 2 + (pts.y - d.dy) ^ 2, d.cy, d.cx
        limit 1
      ) d
    ),
    -- Which disc each place is counted in, if any.
    members as materialized (
      select pts.id, d.cx, d.cy
      from pts
      join discs d on d.cx = pts.cx and d.cy = pts.cy
      union all
      select id, cx, cy from absorbed
    ),
    disc_counts as (
      select cx, cy, count(*)::int as n from members group by cx, cy
    ),
    cell_best as (
      select distinct on (m.cx, m.cy)
             m.cx, m.cy, pts.name, rk.rank, rk.band,
             max(rk.band) over (partition by m.cx, m.cy) as best_band
      from members m
      join pts on pts.id = m.id
      left join ranks rk on rk.place_id = pts.id
      order by m.cx, m.cy, rk.band desc nulls last, rk.rank asc nulls last,
               pts.rating desc nulls last, pts.rating_count desc,
               pts.name asc, pts.id asc
    ),
    cluster_rows as (
      select ${`${z}/${x}/${y}/`}::text || d.cx || '/' || d.cy as id,
             dc.n as count,
             cb.best_band::int as band,
             cb.name,
             case when cb.band is null then null else cb.rank end as rank,
             ${mvtGeom(sql`ST_SetSRID(ST_MakePoint(d.dx, d.dy), 3857)`)} as geom
      from discs d
      join disc_counts dc on dc.cx = d.cx and dc.cy = d.cy
      join cell_best cb on cb.cx = d.cx and cb.cy = d.cy
      where d.cx between 0 and ${cells - 1} and d.cy between 0 and ${cells - 1}
    ),
    point_rows as (
      select pts.id::text as id,
             pts.name,
             pts.kind,
             rk.band as band,
             rk.rank as rank,
             pts.rating::float8 as rating,
             pts.rating_count as "ratingCount",
             ${photoSql(sql`pts.id`)}::text as "photoId",
             ${viewer === null ? sql`false` : sql`coalesce(pts.created_by = ${viewer}::uuid, false)`} as mine,
             pts.review_status as "reviewStatus",
             ${mvtGeom(sql`ST_SetSRID(ST_MakePoint(pts.x, pts.y), 3857)`)} as geom
      from pts
      left join ranks rk on rk.place_id = pts.id
      where pts.inside
        and not exists (select 1 from members m where m.id = pts.id)
    )
    select
      coalesce((select ST_AsMVT(c, ${CLUSTERS_LAYER}, ${TILE_EXTENT}, 'geom') from cluster_rows c), ''::bytea)
      || coalesce((select ST_AsMVT(p, ${PLACES_LAYER}, ${TILE_EXTENT}, 'geom') from point_rows p), ''::bytea)
      as bytes
  `);
  const bytes = rows[0]?.bytes ?? null;
  return bytes === null ? Buffer.alloc(0) : Buffer.from(bytes);
};

/* -------------------------------------------------------------------------- */
/* In view                                                                     */
/* -------------------------------------------------------------------------- */

type InViewRow = {
  readonly id: string;
  readonly name: string;
  readonly lng: number | string;
  readonly lat: number | string;
  readonly kind: string | null;
  readonly categories: readonly string[] | null;
  readonly rating: number | string | null;
  readonly confidence: number | string | null;
  readonly is_verified: boolean | null;
  readonly review_status: string;
  readonly rating_count: number;
  readonly band: number | null;
  readonly photo_id: string | null;
};

const toNumber = (value: number | string | null): number | null =>
  value === null ? null : Number(value);

/**
 * The "In view" rows for `bounds`, best first (rating, then how many ratings
 * it stands on, then name), and the total.
 */
export const placesInView = async (
  db: DbOrTx,
  ctx: Ctx,
  bounds: MapBounds,
  filters: MapPointFilters,
  window: { readonly offset: number; readonly limit: number },
): Promise<{ readonly total: number; readonly rows: readonly MapPlace[] }> => {
  const box: Box = {
    srid: 4326,
    xmin: sql`${bounds.west}::float8`,
    ymin: sql`${bounds.south}::float8`,
    xmax: sql`${bounds.east}::float8`,
    ymax: sql`${bounds.north}::float8`,
  };
  const points = pointsSql(ctx.viewerId, box, filters);
  if (points === null) return { total: 0, rows: [] };

  const counted = await db.execute<{ total: number }>(
    sql`select count(*)::int as total from ${points} pts`,
  );
  const total = Number(counted.rows[0]?.total ?? 0);
  if (total === 0 || window.offset >= total) return { total, rows: [] };

  const { rows } = await db.execute<InViewRow>(sql`
    select pts.id, pts.name, pts.x as lng, pts.y as lat, pts.kind,
           pts.categories, pts.rating, p.confidence, p.is_verified,
           pts.review_status, pts.rating_count,
           ${bandSql(ctx.viewerId, sql`pts.id`)} as band,
           ${photoSql(sql`pts.id`)} as photo_id
    from ${points} pts
    join public.places p on p.id = pts.id
    order by pts.rating desc nulls last, pts.rating_count desc, pts.name, pts.id
    limit ${window.limit} offset ${window.offset}
  `);
  return {
    total,
    rows: rows.map(
      (row): MapPlace => ({
        kind: "place",
        placeId: row.id,
        name: row.name,
        location: { lng: Number(row.lng), lat: Number(row.lat) },
        primaryCategory: row.kind,
        categories: row.categories ?? [],
        rating: toNumber(row.rating),
        confidence: toNumber(row.confidence),
        isVerified: row.is_verified,
        reviewStatus: reviewStatusOf(row.review_status),
        ratingCount: row.rating_count,
        myBand: row.band,
        photoFileId: row.photo_id,
      }),
    ),
  };
};

const reviewStatusOf = (value: string): PlaceReviewStatus =>
  isPlaceReviewStatus(value) ? value : "pending";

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
