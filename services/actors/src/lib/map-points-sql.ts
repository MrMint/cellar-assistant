/**
 * The map's one predicate (MC-tiles, rulings L18, L30, L31): every place the
 * viewer may see in a box under the map's filters, shared by the tiles
 * (`map-tiles.ts`), "In view" (`map-in-view.ts`) and the towns. Moved out of
 * `map-tiles.ts` unchanged (mapperf seam); the tile stream owns it.
 */
import type { VisitStatusFilter } from "@cellar-assistant/contracts";
import { type SQL, sql } from "@cellar-assistant/db/orm";
import type { TierListFilter } from "./tier-list-visibility.ts";

export type MapPointFilters = {
  readonly categories: readonly string[];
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

const quote = (value: string): string =>
  `"${value.replace(/\\/g, "\\\\").replace(/"/g, '\\"')}"`;

export const textArray = (values: readonly string[]) =>
  sql`${`{${values.map(quote).join(",")}}`}::text[]`;

export const uuidArray = (ids: readonly string[]) =>
  sql`${`{${ids.join(",")}}`}::uuid[]`;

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
    const visited = sql`exists (
      select 1 from public.user_place_interactions upi
      where upi.place_id = src.id
        and upi.user_id = ${viewerId}::uuid
        and upi.is_visited = true
    )`;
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
export const pointsSql = (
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
