/**
 * Home's Near rows (Landing "near", H5-29), pure (`near.test.ts`): `/search`'s
 * nearby place, plus the viewer's band and rank from `nearbyPlaces`, and the
 * words a row says. Not in the client module, so the server half can map
 * its first read too.
 */
import { type Band, bandName } from "@/components/app/parts/Rank";
import { formatCategoryName } from "@/components/map/places/place-utils";
import {
  type NearbyPlace,
  nearbyPlacesFromNodes,
} from "@/components/search/adapter";
import type { ResultOf } from "@/lib/api/graphql";
import { formatMetres } from "./landing";
import type { HomeNearbyPlacesQuery } from "./queries";

/**
 * How many places Home's Near reads (Show more grows into them), on the
 * server's first read and the client's alike, so the client's read restores
 * the server's. `nearbyPlaces` refuses a `limit` over 20 (`NEARBY_MAX_LIMIT`
 * in the API) with a VALIDATION error: the client's old 24 failed every
 * time, and a 6-feature first read is "taken before the distance sort", so
 * it could miss the place you stand in (H5-134, FI1-1).
 */
export const NEAR_READ = 20;

export type NearPlace = NearbyPlace & {
  /** Your rank on your biggest place list holding it; null when unranked. */
  readonly rank: number | null;
  /** Your best band for it, 1–5; null when it is on none of your lists. */
  readonly band: Band | null;
};

type NearNode = NonNullable<
  ResultOf<typeof HomeNearbyPlacesQuery>["me"]
>["nearbyPlaces"]["edges"][number]["node"];

const asBand = (value: number | null | undefined): Band | null =>
  value === 1 || value === 2 || value === 3 || value === 4 || value === 5
    ? value
    : null;

export const nearPlacesFromNodes = (
  nodes: readonly NearNode[],
): NearPlace[] => {
  const places = nearbyPlacesFromNodes(nodes);
  return places.map((place, index) => {
    const band = asBand(nodes[index]?.band);
    const rank = nodes[index]?.rank ?? null;
    // A rank tile needs both: a rank without a band draws no tile.
    return band === null || rank === null
      ? { ...place, rank: null, band: null }
      : { ...place, rank, band };
  });
};

/**
 * The row's words: "Tea house · 366 m · Good" for a ranked place, "… · Not
 * ranked" for the rest; the link's name leads with "Number 50" when ranked.
 */
export const nearRowWords = (
  place: NearPlace,
): { meta: string; label: string } => {
  const kind = formatCategoryName(place.primaryCategory);
  const distance = formatMetres(place.distanceMeters);
  const standing = place.band === null ? "Not ranked" : bandName(place.band);
  const parts = [kind, distance, standing].filter((part) => part !== "");
  return {
    meta: parts.join(" · "),
    label: [
      place.rank === null ? null : `Number ${place.rank}`,
      place.name,
      ...parts,
    ]
      .filter((part): part is string => part !== null && part !== "")
      .join(", "),
  };
};
