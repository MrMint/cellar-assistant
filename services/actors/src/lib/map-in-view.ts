/**
 * The map's "In view" rows and count (MC-tiles, L30), over the tiles' own
 * predicate ({@link pointsSql}), so a place is in the count exactly when a
 * tile draws it. Moved out of `map-tiles.ts` unchanged (mapperf seam).
 */
import type {
  Ctx,
  MapBounds,
  MapPlace,
  PlaceReviewStatus,
} from "@cellar-assistant/contracts";
import { isPlaceReviewStatus } from "@cellar-assistant/contracts";
import { sql } from "@cellar-assistant/db/orm";
import type { DbOrTx } from "./db.ts";
import {
  type Box,
  bandSql,
  type MapPointFilters,
  photoSql,
  pointsSql,
} from "./map-points-sql.ts";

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
