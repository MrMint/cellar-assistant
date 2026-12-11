/**
 * The map's "In view" rows and count (MC-tiles, L30), over the tiles' own
 * predicate, so a place is in the count exactly when a tile draws it.
 *
 * mapperf (P3, L10, spec-gap 15): the box is counted once, exactly up to
 * {@link IN_VIEW_COUNT_CAP} and as "more" past it, and the count rides in the
 * page's cursor, so a later page of the same box and filters does not count
 * again. Pages are keyset, not offset: a cursor carries its row's sort key and
 * the next page starts after it, so page five costs what page one does.
 *
 * Two plans, picked by the count, for the shared places with no filter but a
 * minimum rating (the common case), each served by its own index from
 * `20261211040000_map_in_view`:
 *
 * - **Up to the cap**, every place in the box is read from the lat-band index
 *   (`places_in_view_band_idx`: index-only, ≤ 10,000 entries) and the page is
 *   a top-N sort of those.
 * - **Past it**, the page is read in sort order from `places_in_view_order_idx`
 *   (index-only), keeping the first places that fall in the box; with more
 *   than 10,000 of them in the box that stops early. Sorting 100,000 Tokyo
 *   places for each page took 0.6–3 s.
 *
 * The count reads the band index too (index-only), so a dense box's count no
 * longer fetches 10,000 heap pages from the gist (0.1–3 s cold).
 *
 * Any other filter takes the shared predicate ({@link pointsSql}) as before,
 * with the same cursor and count cap. Both read the same set of places: the
 * fast path states the predicate over `map_points` the way {@link pointsSql}
 * does (half-open box, the viewer's own unshared places), and
 * `map-in-view.test.ts` holds them equal.
 */
import { createHash } from "node:crypto";
import type {
  Ctx,
  MapBounds,
  MapInViewPage,
  MapPlace,
  PlaceReviewStatus,
} from "@cellar-assistant/contracts";
import {
  isPlaceReviewStatus,
  ValidationError,
} from "@cellar-assistant/contracts";
import { type SQL, sql } from "@cellar-assistant/db/orm";
import type { DbOrTx } from "./db.ts";
import {
  type Box,
  bandSql,
  type MapPointFilters,
  photoSql,
  pointsSql,
} from "./map-points-sql.ts";

/** L10: "In view" counts exactly up to this, and reads "10,000+" past it. */
export const IN_VIEW_COUNT_CAP = 10_000;

/** What `total` holds for a box with more than the cap: the cap, plus one. */
export const IN_VIEW_COUNT_LIMIT = IN_VIEW_COUNT_CAP + 1;

/**
 * Up to this many places, a box is read whole from the band index and sorted;
 * past it, its pages are walked from the order index. Measured at prod scale
 * (2026-12-10): a walk reads about 100,000 index entries before its first page
 * fills in every dense box tried (names in a box sort late), so sorting a box
 * of 13,600 (Tokyo, 0.067°) beats walking 192,000; past 30,000 the walk wins.
 */
export const IN_VIEW_SORT_LIMIT = 30_000;

/* -------------------------------------------------------------------------- */
/* The cursor                                                                  */
/* -------------------------------------------------------------------------- */

/**
 * A row's place in the order: rating best first with no rating last, then
 * more ratings first, then name, then id. As index expressions, so one row
 * comparison is both the order and the keyset bound: `coalesce(-rating, 99)`
 * (ratings are 0–5, so 99 sorts after all of them) and `-rating_count`.
 */
type SortKey = readonly [rank: string, count: number, name: string, id: string];

export type InViewCursor = {
  /** The row's 0-based position in the box's order. */
  readonly offset: number;
  /** The box's count when its first page was read (capped, L10). */
  readonly total: number;
  /** {@link inViewHash} of the box and filters the count was taken for. */
  readonly view: string;
  /**
   * How the box's pages are read: `s`, the whole box sorted (it holds at most
   * {@link IN_VIEW_SORT_LIMIT}), or `w`, walked from the order index.
   */
  readonly plan: "s" | "w";
  readonly key: SortKey;
};

const CURSOR =
  /^inview:(\d{1,6}):(\d{1,5}):([0-9a-f]{16}):([sw]):([A-Za-z0-9_-]+)$/;
const DECIMAL = /^-?\d{1,3}(\.\d{1,4})?$/;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * `inview:<offset>:<total>:<hash>:<plan>:<key>` (spec-gap 15). Opaque to
 * clients.
 */
export const inViewCursor = (cursor: InViewCursor): string =>
  `inview:${cursor.offset}:${cursor.total}:${cursor.view}:${cursor.plan}:${Buffer.from(
    JSON.stringify(cursor.key),
  ).toString("base64url")}`;

/** Throws a `ValidationError` for anything {@link inViewCursor} did not mint. */
export const parseInViewCursor = (text: string): InViewCursor => {
  const refuse = () => new ValidationError(`not an In view cursor: ${text}`);
  const match = CURSOR.exec(text);
  if (match === null) throw refuse();
  const [, offset, total, view, plan, encoded] = match;
  let key: unknown;
  try {
    key = JSON.parse(Buffer.from(encoded ?? "", "base64url").toString("utf8"));
  } catch {
    throw refuse();
  }
  if (
    !Array.isArray(key) ||
    key.length !== 4 ||
    typeof key[0] !== "string" ||
    !DECIMAL.test(key[0]) ||
    !Number.isSafeInteger(key[1]) ||
    typeof key[2] !== "string" ||
    typeof key[3] !== "string" ||
    !UUID.test(key[3])
  ) {
    throw refuse();
  }
  const count = Number(total);
  if (count > IN_VIEW_COUNT_LIMIT) throw refuse();
  return {
    offset: Number(offset),
    total: count,
    view: view ?? "",
    plan: plan === "w" ? "w" : "s",
    key: [key[0], key[1], key[2], key[3]],
  };
};

/**
 * The box and filters a count belongs to: a cursor replayed for anything else
 * (another box, other filters, another viewer, a list the viewer has since
 * lost sight of) recounts.
 */
export const inViewHash = (
  viewerId: string | null,
  bounds: MapBounds,
  filters: MapPointFilters,
): string =>
  createHash("sha256")
    .update(
      JSON.stringify([
        viewerId,
        [bounds.west, bounds.south, bounds.east, bounds.north],
        [...filters.categories].sort(),
        // FR-8: kept only when set, so a cursor from before kinds still reads.
        ...(filters.kinds.length > 0
          ? [{ kinds: [...filters.kinds].sort() }]
          : []),
        filters.minRating,
        filters.tierListFilter.kind === "filter"
          ? [...filters.tierListFilter.ids].sort()
          : filters.tierListFilter.kind,
        filters.visitStatus,
      ]),
    )
    .digest("hex")
    .slice(0, 16);

/* -------------------------------------------------------------------------- */
/* SQL                                                                         */
/* -------------------------------------------------------------------------- */

type KeyRow = {
  readonly id: string;
  readonly rank: string;
  readonly count: number;
  readonly name: string;
};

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

/** The sort key over a row `t` with `rating` and `rating_count`. */
const rankOf = (t: string) => sql.raw(`coalesce(-${t}.rating, 99)`);
const countOf = (t: string) => sql.raw(`(-${t}.rating_count)`);
const orderOf = (t: string) =>
  sql.raw(
    `coalesce(-${t}.rating, 99), (-${t}.rating_count), ${t}.name, ${t}.id`,
  );

/** Rows strictly after `key` in the order (the keyset bound). */
const afterKey = (t: string, key: SortKey | null): SQL =>
  key === null
    ? sql`true`
    : sql`(${orderOf(t)}) > (${key[0]}::numeric, ${key[1]}::int, ${key[2]}::text, ${key[3]}::uuid)`;

/**
 * The exact half-open box over `t.location`. `banded`: as the band index's
 * own expressions, so the planner matches them (`floor(lat * 10)` is its lead
 * column; the IN-list of bands is how a range of it becomes index bounds).
 * `opaque`: the same test as `x + 0` (exact for any float), which no index
 * matches, so a box past the cap cannot be planned as a skip scan of the band
 * index and a sort of every place in it (Tokyo 1.07°: 225k rows, 630 ms)
 * instead of the order index's walk (35–50 ms).
 */
const inBox = (
  t: string,
  bounds: MapBounds,
  form: "plain" | "banded" | "opaque",
): SQL => {
  const zero = form === "opaque" ? " + 0" : "";
  const x = sql.raw(`ST_X(${t}.location::geometry)${zero}`);
  const y = sql.raw(`ST_Y(${t}.location::geometry)${zero}`);
  const box = sql`${x} >= ${bounds.west}::float8 and ${x} < ${bounds.east}::float8
    and ${y} >= ${bounds.south}::float8 and ${y} < ${bounds.north}::float8`;
  if (form !== "banded") return box;
  const band = sql.raw(`floor(ST_Y(${t}.location::geometry) * 10)::int`);
  const [low, high] = [
    Math.floor(Math.max(-90, bounds.south) * 10),
    Math.floor(Math.min(90, bounds.north) * 10),
  ];
  return sql`${band} = any(array(select generate_series(${low}::int, ${high}::int))) and ${box}`;
};

const minRatingOf = (t: string, filters: MapPointFilters): SQL =>
  filters.minRating === null
    ? sql`true`
    : sql`${sql.raw(t)}.rating >= ${filters.minRating}::float8`;

/** The viewer's own places no one else sees yet, in the box (as pointsSql). */
const ownSql = (
  viewerId: string | null,
  bounds: MapBounds,
  filters: MapPointFilters,
  key: SortKey | null,
): SQL | null =>
  viewerId === null
    ? null
    : sql`
      select o.id, ${rankOf("o")} as rank, ${countOf("o")} as count, o.name
      from (
        select p.id, p.name, p.location, p.rating,
               coalesce(p.review_count, 0)::int as rating_count
        from public.places p
        where p.created_by = ${viewerId}::uuid
          and p.review_status <> 'approved'
          and p.is_active = true
          and p.location is not null
      ) o
      where ${inBox("o", bounds, "plain")} and ${minRatingOf("o", filters)}
        and ${afterKey("o", key)}`;

/** Whether the fast path covers these filters: none but a minimum rating. */
const unfiltered = (filters: MapPointFilters): boolean =>
  filters.categories.length === 0 &&
  filters.kinds.length === 0 &&
  filters.tierListFilter.kind === "none" &&
  filters.visitStatus === null;

/**
 * The box's places read straight from the band index, at most
 * {@link IN_VIEW_SORT_LIMIT} + 1 of them, the viewer's own unshared ones
 * included: how many there are (up to that), and, when that is all of them,
 * the `limit` best after `key`. Materialized, so the read is planned without
 * the LIMIT and cannot become an ordered scan of the whole world.
 */
const scanFast = async (
  db: DbOrTx,
  viewerId: string | null,
  bounds: MapBounds,
  filters: MapPointFilters,
  key: SortKey | null,
  limit: number,
): Promise<{ readonly n: number; readonly rows: readonly KeyRow[] }> => {
  const own = ownSql(viewerId, bounds, filters, null);
  const { rows } = await db.execute<KeyRow & { readonly n: number }>(sql`
    with boxed as materialized (
      select * from (
        select mp.id, ${rankOf("mp")} as rank, ${countOf("mp")} as count, mp.name
        from public.map_points mp
        where ${inBox("mp", bounds, "banded")} and ${minRatingOf("mp", filters)}
        ${own === null ? sql`` : sql`union all ${own}`}
      ) s
      limit ${IN_VIEW_SORT_LIMIT + 1}
    ), counted as (select count(*)::int as n from boxed)
    select c.n, r.id, r.rank::text as rank, r.count, r.name
    from counted c
    left join lateral (
      select b.* from boxed b
      where c.n <= ${IN_VIEW_SORT_LIMIT} and ${keyAfter("b", key)}
      order by b.rank, b.count, b.name, b.id
      limit ${limit}
    ) r on true
  `);
  return {
    n: Number(rows[0]?.n ?? 0),
    rows: rows.filter((row) => row.id !== null),
  };
};

/**
 * The `limit` best after `key` in a box holding more than
 * {@link IN_VIEW_SORT_LIMIT} places: walk the order index and keep what falls
 * in the box. The box test is `opaque`, so no index matches it, and the order
 * index is the only plan that is not a sort of every place in the box.
 */
const walkFast = async (
  db: DbOrTx,
  viewerId: string | null,
  bounds: MapBounds,
  filters: MapPointFilters,
  key: SortKey | null,
  limit: number,
): Promise<readonly KeyRow[]> => {
  const own = ownSql(viewerId, bounds, filters, key);
  const { rows } = await db.execute<KeyRow>(sql`
    select u.id, u.rank::text as rank, u.count, u.name from (
      (select mp.id, ${rankOf("mp")} as rank, ${countOf("mp")} as count, mp.name
       from public.map_points mp
       where ${inBox("mp", bounds, "opaque")} and ${minRatingOf("mp", filters)}
         and ${afterKey("mp", key)}
       order by ${orderOf("mp")}
       limit ${limit})
      ${own === null ? sql`` : sql`union all ${own}`}
    ) u
    order by u.rank, u.count, u.name, u.id
    limit ${limit}
  `);
  return rows;
};

/** The keyset bound over already-computed `rank` and `count` columns. */
const keyAfter = (t: string, key: SortKey | null): SQL =>
  key === null
    ? sql`true`
    : sql`(${sql.raw(`${t}.rank, ${t}.count, ${t}.name, ${t}.id`)}) > (${key[0]}::numeric, ${key[1]}::int, ${key[2]}::text, ${key[3]}::uuid)`;

/** The shared predicate, for any filter the fast path does not cover. */
const pointsOf = (
  viewerId: string | null,
  bounds: MapBounds,
  filters: MapPointFilters,
): SQL | null => {
  const box: Box = {
    srid: 4326,
    xmin: sql`${bounds.west}::float8`,
    ymin: sql`${bounds.south}::float8`,
    xmax: sql`${bounds.east}::float8`,
    ymax: sql`${bounds.north}::float8`,
  };
  return pointsSql(viewerId, box, filters);
};

const countFiltered = async (db: DbOrTx, points: SQL): Promise<number> => {
  const { rows } = await db.execute<{ total: number }>(sql`
    select count(*)::int as total
    from (select 1 from ${points} pts limit ${IN_VIEW_COUNT_LIMIT}) c
  `);
  return Number(rows[0]?.total ?? 0);
};

const keysFiltered = async (
  db: DbOrTx,
  points: SQL,
  key: SortKey | null,
  limit: number,
): Promise<readonly KeyRow[]> => {
  const { rows } = await db.execute<KeyRow>(sql`
    select pts.id, ${rankOf("pts")}::text as rank, ${countOf("pts")} as count,
           pts.name
    from ${points} pts
    where ${afterKey("pts", key)}
    order by ${orderOf("pts")}
    limit ${limit}
  `);
  return rows;
};

/** The rows the list shows, for the page's ids. */
const rowsOf = async (
  db: DbOrTx,
  viewerId: string | null,
  ids: readonly string[],
): Promise<ReadonlyMap<string, MapPlace>> => {
  if (ids.length === 0) return new Map();
  const { rows } = await db.execute<InViewRow>(sql`
    select p.id, p.name,
           ST_X(p.location::geometry) as lng, ST_Y(p.location::geometry) as lat,
           p.primary_category as kind, p.categories, p.rating, p.confidence,
           p.is_verified, p.review_status::text as review_status,
           coalesce(p.review_count, 0)::int as rating_count,
           ${bandSql(viewerId, sql`p.id`)} as band,
           ${photoSql(sql`p.id`)} as photo_id
    from public.places p
    where p.id = any(${`{${ids.join(",")}}`}::uuid[])
  `);
  return new Map(rows.map((row) => [row.id, placeOf(row)]));
};

const toNumber = (value: number | string | null): number | null =>
  value === null ? null : Number(value);

const placeOf = (row: InViewRow): MapPlace => ({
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
});

const reviewStatusOf = (value: string): PlaceReviewStatus =>
  isPlaceReviewStatus(value) ? value : "pending";

/* -------------------------------------------------------------------------- */
/* In view                                                                     */
/* -------------------------------------------------------------------------- */

/**
 * One page of the "In view" rows for `bounds`, best first, after `after` (a
 * cursor this function minted, already parsed). `total` is the box's count,
 * capped at {@link IN_VIEW_COUNT_LIMIT}: counted when `after` is null or was
 * minted for another box or filters, else carried over from `after`.
 */
export const placesInView = async (
  db: DbOrTx,
  ctx: Ctx,
  bounds: MapBounds,
  filters: MapPointFilters,
  page: { readonly first: number; readonly after: InViewCursor | null },
): Promise<MapInViewPage> => {
  const viewerId = ctx.viewerId;
  const view = inViewHash(viewerId, bounds, filters);
  const after = page.after;
  const key = after?.key ?? null;
  const limit = page.first + 1;

  let total: number;
  let keys: readonly KeyRow[];
  let plan: InViewCursor["plan"] = "s";
  if (unfiltered(filters)) {
    const walk = () => walkFast(db, viewerId, bounds, filters, key, limit);
    if (after !== null && after.view === view && after.plan === "w") {
      // Counted on the first page, and too many to sort.
      total = after.total;
      plan = "w";
      keys = await walk();
    } else {
      // One read of the band index: the count, and the page when the box is
      // small enough to sort. A box that has grown past the limit since its
      // first page is walked from here on.
      const scan = await scanFast(db, viewerId, bounds, filters, key, limit);
      plan = scan.n <= IN_VIEW_SORT_LIMIT ? "s" : "w";
      keys = plan === "s" ? scan.rows : await walk();
      total =
        after !== null && after.view === view
          ? after.total
          : Math.min(scan.n, IN_VIEW_COUNT_LIMIT);
    }
  } else {
    const points = pointsOf(viewerId, bounds, filters);
    if (points === null) return emptyInView();
    total =
      after !== null && after.view === view
        ? after.total
        : await countFiltered(db, points);
    keys = total === 0 ? [] : await keysFiltered(db, points, key, limit);
  }

  const shown = keys.slice(0, page.first);
  const places = await rowsOf(
    db,
    viewerId,
    shown.map((row) => row.id),
  );
  const start = after === null ? 0 : after.offset + 1;
  const entries = shown.flatMap((row, index) => {
    const node = places.get(row.id);
    if (node === undefined) return [];
    return [
      {
        cursor: inViewCursor({
          offset: start + index,
          total,
          view,
          plan,
          key: [row.rank, Number(row.count), row.name, row.id],
        }),
        node,
      },
    ];
  });
  return {
    entries,
    hasNextPage: keys.length > page.first,
    hasPreviousPage: after !== null,
    totalCount: total,
    total,
  };
};

const emptyInView = (): MapInViewPage => ({
  entries: [],
  hasNextPage: false,
  hasPreviousPage: false,
  totalCount: 0,
  total: 0,
});
