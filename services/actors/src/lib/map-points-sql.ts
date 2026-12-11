/**
 * The map's one predicate (MC-tiles, rulings L18, L30, L31): every place the
 * viewer may see in a box under the map's filters, shared by the tiles
 * (`map-tiles.ts`), "In view" (`map-in-view.ts`) and the towns. Moved out of
 * `map-tiles.ts` unchanged (mapperf seam); the tile stream owns it.
 */
import {
  MAP_KIND_CATEGORIES,
  type MapKind,
  type VisitStatusFilter,
} from "@cellar-assistant/contracts";
import { type SQL, sql } from "@cellar-assistant/db/orm";
import type { TierListFilter } from "./tier-list-visibility.ts";

export type MapPointFilters = {
  readonly categories: readonly string[];
  /** FR-8: the kind chips; a place passes by its primary category's kind. */
  readonly kinds: readonly MapKind[];
  readonly minRating: number | null;
  /** Already through `resolveTierListFilter` — never a raw client array. */
  readonly tierListFilter: TierListFilter;
  readonly visitStatus: VisitStatusFilter | null;
};

/** A box in some SRID, half-open on its east and north edges. */
export type Box = {
  readonly srid: 4326 | 3857;
  readonly xmin: SQL;
  readonly ymin: SQL;
  readonly xmax: SQL;
  readonly ymax: SQL;
};

/** EPSG:3857's half-width in metres. */
export const MERCATOR_R = 20037508.342789244;

/** How far inside the world square's east and north edges a clamped place sits, in metres. */
const SQUARE_INSET_M = 0.001;

/**
 * The bands a 4326 envelope is cut along (spec-gap 1): longitude, so no piece
 * is 180° wide, and latitude at the equator, so no meridian edge runs pole to
 * pole (PostGIS refuses an antipodal edge).
 */
const LON_QUADRANTS = [
  [-180, -90],
  [-90, 0],
  [0, 90],
  [90, 180],
] as const;
const LAT_HALVES = [
  [-90, 0],
  [0, 90],
] as const;

const quote = (value: string): string =>
  `"${value.replace(/\\/g, "\\\\").replace(/"/g, '\\"')}"`;

export const textArray = (values: readonly string[]) =>
  sql`${`{${values.map(quote).join(",")}}`}::text[]`;

export const uuidArray = (ids: readonly string[]) =>
  sql`${`{${ids.join(",")}}`}::uuid[]`;

/**
 * FR-8: a row `src` whose primary category (`src.kind`) is of one of `kinds`,
 * by `mapKindOf`: the kind's categories, and for food any `_restaurant` one
 * (no other kind holds one).
 */
export const kindsSql = (kinds: readonly MapKind[]): SQL => {
  const cats = textArray(kinds.flatMap((kind) => MAP_KIND_CATEGORIES[kind]));
  return kinds.includes("food")
    ? sql`(src.kind = any(${cats}) or src.kind like '%\\_restaurant')`
    : sql`src.kind = any(${cats})`;
};

/**
 * The filters' predicates over a row `src` with `id`, `kind`, `categories` and
 * `rating`: the same for the tiles, In view and the towns, so a place is in one
 * exactly when it is in the others.
 */
export const filterClauses = (
  viewerId: string | null,
  filters: MapPointFilters,
): SQL[] => {
  const where: SQL[] = [];
  if (filters.categories.length > 0) {
    const cats = textArray(filters.categories);
    where.push(sql`(src.kind = any(${cats}) or src.categories && ${cats})`);
  }
  if (filters.kinds.length > 0) where.push(kindsSql(filters.kinds));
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
 * Whether `column` (a geography) may lie in `box`, for the gist index on
 * `places.location`. A superset of the box: the exact half-open test is the
 * caller's.
 */
export const pointsNearSql = (box: Box, column: SQL): SQL => {
  // The 4326 envelopes the gist index on `places.location` can use. A
  // geography box is read the short way round, so one wider than 180° of
  // longitude matches nothing it should (spec-gap 1: the z0 and z1 tiles, a
  // world-wide In view), and one from pole to pole has an antipodal edge
  // PostGIS refuses. So the box is cut at longitudes −90, 0 and 90 and at the
  // equator into at most eight pieces, OR'ed (a BitmapOr of index scans); a
  // piece the box does not reach folds away at plan time. There is no
  // whole-world read on the hot path: the towns drive from the lists (L8).
  const lon = (v: SQL) =>
    box.srid === 4326
      ? sql`greatest(-180::float8, least(180::float8, (${v})::float8))`
      : sql`greatest(-180::float8, least(180::float8, (${v})::float8 * 180 / ${MERCATOR_R}::float8))`;
  const lat = (v: SQL) =>
    box.srid === 4326
      ? sql`greatest(-90::float8, least(90::float8, (${v})::float8))`
      : // F-8 (C-2): EPSG:3857 stops at ±85.05°. A box that reaches its
        // top or bottom edge reaches the pole, so a place beyond 85.05° is
        // offered to the box that draws it at the edge (see `point` below).
        sql`(case when (${v})::float8 >= ${MERCATOR_R}::float8 then 90::float8
                  when (${v})::float8 <= -${MERCATOR_R}::float8 then -90::float8
                  else degrees(atan(sinh((${v})::float8 * pi() / ${MERCATOR_R}::float8))) end)`;
  const [west, east, south, north] = [
    lon(box.xmin),
    lon(box.xmax),
    lat(box.ymin),
    lat(box.ymax),
  ];
  const pieces = LON_QUADRANTS.flatMap(([l, r]) =>
    LAT_HALVES.map(
      ([b, t]) => sql`(${west} < ${sql.raw(String(r))}
        and ${east} > ${sql.raw(String(l))}
        and ${south} < ${sql.raw(String(t))}
        and ${north} > ${sql.raw(String(b))}
        and ${column} && ST_MakeEnvelope(
          greatest(${west}, ${sql.raw(String(l))}),
          greatest(${south}, ${sql.raw(String(b))}),
          least(${east}, ${sql.raw(String(r))}),
          least(${north}, ${sql.raw(String(t))}), 4326)::geography)`,
    ),
  );
  return sql`(${sql.join(pieces, sql` or `)})`;
};

/**
 * Every place the viewer may see in `box` under `filters`, as a subquery with
 * `id`, `name`, `kind`, `rating`, `rating_count`, `created_by`,
 * `review_status`, `unshared`, `x`, `y` (the point in the box's SRID).
 *
 * Returns `null` when the answer is empty without asking (a denied tier-list
 * filter, a visit filter with no viewer).
 */
export const pointsSql = (
  viewerId: string | null,
  box: Box,
  filters: MapPointFilters,
): SQL | null => {
  if (filters.tierListFilter.kind === "empty") return null;
  if (filters.visitStatus !== null && viewerId === null) return null;

  const near = (column: SQL) => pointsNearSql(box, column);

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

  // A tier-list filter names a few hundred places at most: read those by
  // primary key rather than every point in the box and then the list (a
  // 6-place list over Tokyo at z4 scanned 700k points, > 60 s). The list
  // predicate in `where` still decides; this only picks the driving set.
  // Nor is the gist test applied to them: the exact box test below decides,
  // and offered the index the planner probed it once per listed place
  // (8k rows each, 2 s cold, Tokyo z14) instead of reading six by key.
  const listDriven = filters.tierListFilter.kind === "filter";
  const shared =
    filters.tierListFilter.kind === "filter"
      ? sql`(
          select distinct tli.place_id as id
          from public.tier_list_items tli
          where tli.tier_list_id = any(${uuidArray(filters.tierListFilter.ids)})
            and tli.place_id is not null
        ) listed
        join public.map_points mp on mp.id = listed.id`
      : sql`public.map_points mp`;

  // In EPSG:3857 a place is clamped into the world square, as the index
  // clamps it (`WEB_MERCATOR_MAX_LAT`), just inside the half-open east and
  // north edges: a place above 85.05° (or at 180°) draws on the edge tile
  // rather than on none (F-8, C-2).
  const inSquare = (v: SQL) =>
    sql`greatest(-${MERCATOR_R}::float8, least(${MERCATOR_R - SQUARE_INSET_M}::float8, ${v}))`;
  const point = (axis: "x" | "y") =>
    box.srid === 4326
      ? sql`${sql.raw(axis === "x" ? "ST_X" : "ST_Y")}(s.location::geometry)`
      : inSquare(
          sql`${sql.raw(axis === "x" ? "ST_X" : "ST_Y")}(ST_Transform(s.location::geometry, 3857))`,
        );

  return sql`(
    select src.* from (
      select s.id, s.name, s.kind, s.categories, s.rating, s.rating_count,
             s.created_by, s.review_status, s.unshared,
             ${point("x")} as x, ${point("y")} as y
      from (
        select mp.id, mp.name, mp.location, mp.kind, mp.categories,
               mp.rating, mp.rating_count, mp.created_by,
               'approved'::text as review_status, false as unshared
        from ${shared}
        where ${listDriven ? sql`true` : near(sql`mp.location`)}
        ${own}
      ) s
    ) src
    where ${sql.join(where, sql` and `)}
  )`;
};

/** The viewer's best band for a place, across the tier lists they created. */
export const bandSql = (viewerId: string | null, placeId: SQL): SQL =>
  viewerId === null
    ? sql`null::int`
    : sql`(
        select max(tli.band)::int
        from public.tier_list_items tli
        join public.tier_lists tl on tl.id = tli.tier_list_id
        where tli.place_id = ${placeId}
          and tl.created_by_id = ${viewerId}::uuid
      )`;

/** `map_points.photo_id`'s rule, for a place that may be the viewer's own. */
export const photoSql = (placeId: SQL): SQL => sql`(
  select pgp.storage_file_id
  from public.place_google_photos pgp
  where pgp.place_id = ${placeId} and pgp.storage_file_id is not null
  order by pgp.display_order asc, pgp.created_at asc
  limit 1
)`;
