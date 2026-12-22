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
import type { Units } from "@/components/user/distance";
import type { ResultOf } from "@/lib/api/graphql";
import { formatMetres, placeYouAreAt } from "./landing";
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
 * Where Home's Near sits (Landing `bar`, `near`; F-182): right under To
 * finish when you are at a place, else after Open.
 */
export type NearSlot = "at-place" | "after-open";

/**
 * What Near draws (Landing `bar`, `near`; F-182, RV1-5): at a place — the one
 * MC-where names, else the nearest within `AT_PLACE_METRES` — it is "Near
 * <place>", in the at-place slot, and leaves that place out of its rows,
 * count and chips (the where-block already shows it); else "Near <cellar>"
 * when MC-where names one of your cellars, else "Near you", after Open.
 * "Not at a place" (R-19) is no place either: "Near you", with every place.
 */
export const nearView = <
  P extends {
    readonly id: string;
    readonly name: string;
    readonly coordinates: readonly [number, number];
  },
>({
  places,
  point,
  wherePlace,
  nowhere = false,
  whereCellarName,
  cellarPlaceId,
}: {
  places: readonly P[];
  point: { readonly lat: number; readonly lng: number };
  wherePlace?: { readonly id: string; readonly name: string } | null;
  /** "Not at a place" is the pick that counts: standing at one is no answer. */
  nowhere?: boolean;
  whereCellarName?: string | null;
  /**
   * Set when {@link nearOrigin} read around the cellar's place, not you: you
   * are not standing there, so no place is "here", and the cellar's own
   * place is left out of the rows.
   */
  cellarPlaceId?: string | null;
}): { slot: NearSlot; title: string; places: P[] } => {
  const fromCellar = cellarPlaceId != null;
  const at =
    wherePlace ??
    (fromCellar || nowhere
      ? null
      : (placeYouAreAt(places, point)?.place ?? null));
  if (at != null)
    return {
      slot: "at-place",
      title: `Near ${at.name}`,
      places: places.filter((place) => place.id !== at.id),
    };
  return {
    slot: "after-open",
    title:
      whereCellarName != null &&
      whereCellarName !== "" &&
      (fromCellar || !nowhere)
        ? `Near ${whereCellarName}`
        : "Near you",
    places: fromCellar
      ? places.filter((place) => place.id !== cellarPlaceId)
      : [...places],
  };
};

/**
 * Where Near reads from (F-59, H5C-homea-1, FR-28): the place you said you
 * are at, so the rows are near the place the title names (HOME-4); else your
 * location (live or the cookie's) when there is one; else, when MC-where names a cellar with a
 * place (`Cellar.place`), that place's point, so "Near <cellar>" holds with
 * location off; else nowhere, and Near draws nothing.
 */
export const nearOrigin = ({
  place: picked = null,
  live,
  cellar,
}: {
  /** The point of the place MC-where names. */
  place?: { readonly lat: number; readonly lng: number } | null;
  live: { readonly lat: number; readonly lng: number } | null;
  cellar: {
    readonly name: string;
    readonly place?: {
      readonly id: string;
      readonly location: { readonly lat: number; readonly lng: number };
    } | null;
  } | null;
}): {
  point: { lat: number; lng: number };
  cellarPlaceId: string | null;
} | null => {
  if (picked !== null) return { point: picked, cellarPlaceId: null };
  if (live !== null) return { point: live, cellarPlaceId: null };
  const place = cellar?.place;
  if (place == null) return null;
  return {
    point: { lat: place.location.lat, lng: place.location.lng },
    cellarPlaceId: place.id,
  };
};

/**
 * The row's words:"Tea house · 366 m · Good" for a ranked place, "… · Not
 * ranked" for the rest; the link's name leads with "Number 50" when ranked.
 */
export const nearRowWords = (
  place: NearPlace,
  units: Units = "km",
): { meta: string; label: string } => {
  const kind = formatCategoryName(place.primaryCategory);
  const distance = formatMetres(place.distanceMeters, units);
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
