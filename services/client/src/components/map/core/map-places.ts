import { mapKindOf } from "@cellar-assistant/contracts/map-tiles";
import { type Band, bandName } from "@/components/app/parts/Rank";
import { formatDistanceIn, type Units } from "@/components/user/distance";
import type {
  MapBounds,
  MapDataItem,
  PlaceResult,
  UserLocation,
} from "../types";

/**
 * The map's list, worked out from what the map already holds (Map board:
 * "In view", the kind chips with their live counts, the distance line).
 * Pure, so the dock, the desktop list and the tests share one answer.
 */

/** The map's filter kinds (Map board: Coffee / Food / Bar; desktop "Drinks"). */
export type PlaceKind = "coffee" | "food" | "bar" | "other";

/** The chips' kinds, in the board's order (Map board `FILTERS`, H5-90). */
export const FILTER_KINDS = ["coffee", "food", "bar", "beer", "wine"] as const;
export type FilterKind = (typeof FILTER_KINDS)[number];

/**
 * F-31 (FR-8): one kind mapping, contracts' `mapKindOf`, which the index,
 * the tiles' `kinds=` and In view use too. A place has the kind of its
 * primary category (else its first category), the kind its pin shows, so
 * a chip's count here is the one the server gives.
 */
const primaryOf = (
  place: Pick<PlaceResult, "primary_category" | "categories">,
): string | undefined => place.primary_category || place.categories[0];

const isFilterKind = (kind: string | null): kind is FilterKind =>
  kind !== null && (FILTER_KINDS as readonly string[]).includes(kind);

/** A category's chip (`mapKindOf`); shop, hotel and the rest are "other". */
export function filterKindOfCategory(
  category: string | null | undefined,
): FilterKind | "other" {
  const kind = mapKindOf(category);
  return isFilterKind(kind) ? kind : "other";
}

/** A place's chip, by its primary category. */
export function filterKindOf(
  place: Pick<PlaceResult, "primary_category" | "categories">,
): FilterKind | "other" {
  return filterKindOfCategory(primaryOf(place));
}

/** A category's {@link PlaceKind}: beer and wine places are bars here. */
function kindOfCategory(category: string | null | undefined): PlaceKind {
  const kind = mapKindOf(category);
  if (kind === "coffee" || kind === "food" || kind === "bar") return kind;
  if (kind === "beer" || kind === "wine") return "bar";
  return "other";
}

/** A place's kind, by its primary category. */
export function placeKind(
  place: Pick<PlaceResult, "primary_category" | "categories">,
): PlaceKind {
  return kindOfCategory(primaryOf(place));
}

/**
 * Whether a place of `kind` passes the chips. FRESH-16: Bar holds the beer
 * and wine places too (a beer bar is a bar), which keep their own chips.
 */
export const kindPasses = (
  kind: string,
  kinds: readonly FilterKind[],
): boolean =>
  kinds.length === 0 ||
  (withBarKinds(kinds) as readonly string[]).includes(kind);

/** The chips as the kinds they hold: Bar is bar, beer and wine (FRESH-16). */
export const withBarKinds = (kinds: readonly FilterKind[]): FilterKind[] =>
  kinds.includes("bar")
    ? Array.from(new Set<FilterKind>([...kinds, "beer", "wine"]))
    : [...kinds];

export function matchesKinds(
  place: PlaceResult,
  kinds: readonly FilterKind[],
): boolean {
  return kindPasses(filterKindOf(place), kinds);
}

export function kindCounts(
  places: readonly PlaceResult[],
): Record<PlaceKind, number> {
  const counts: Record<PlaceKind, number> = {
    coffee: 0,
    food: 0,
    bar: 0,
    other: 0,
  };
  for (const place of places) counts[placeKind(place)] += 1;
  return counts;
}

const EARTH_RADIUS_M = 6_371_000;
const toRadians = (degrees: number) => (degrees * Math.PI) / 180;

/** Great-circle metres between two points (haversine). */
export function metersBetween(a: UserLocation, b: UserLocation): number {
  const dLat = toRadians(b.latitude - a.latitude);
  const dLng = toRadians(b.longitude - a.longitude);
  const h =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRadians(a.latitude)) *
      Math.cos(toRadians(b.latitude)) *
      Math.sin(dLng / 2) ** 2;
  return 2 * EARTH_RADIUS_M * Math.asin(Math.min(1, Math.sqrt(h)));
}

const pointOf = (place: PlaceResult): UserLocation => ({
  longitude: place.location.coordinates[0],
  latitude: place.location.coordinates[1],
});

export function distanceTo(
  place: PlaceResult,
  origin: UserLocation | null | undefined,
): number | null {
  return origin ? metersBetween(origin, pointOf(place)) : null;
}

/** Narrow no-break space before a unit (KIT § 4 "Formatting"). */
const NNBSP = " ";

/**
 * "Here" within 25 m (CROSS-LOT "Distance under 25 m"), metres to the
 * nearest 10 under a kilometre, then km to one place under 10 km.
 */
export function distanceWords(meters: number, units: Units = "km"): string {
  if (meters < 25) return "Here";
  if (units === "mi") return formatDistanceIn(meters, units);
  if (meters < 1000) return `${Math.round(meters / 10) * 10}${NNBSP}m`;
  const km = meters / 1000;
  return km < 10 ? `${km.toFixed(1)}${NNBSP}km` : `${Math.round(km)}${NNBSP}km`;
}

/** "coffee_shop" → "Coffee shop". */
export function categoryWords(category: string | undefined): string {
  if (!category || category === "unknown") return "Place";
  const words = category.replaceAll("_", " ").trim();
  return words.charAt(0).toUpperCase() + words.slice(1);
}

/** The row's line: "Coffee shop · 110 m". */
export function placeWhere(
  place: PlaceResult,
  origin: UserLocation | null | undefined,
  units: Units = "km",
): string {
  const kind = categoryWords(place.primary_category);
  const meters = distanceTo(place, origin);
  return meters === null ? kind : `${kind} · ${distanceWords(meters, units)}`;
}

const inside = (place: PlaceResult, bounds: MapBounds): boolean => {
  const [lng, lat] = place.location.coordinates;
  return (
    lat <= bounds.north &&
    lat >= bounds.south &&
    lng <= bounds.east &&
    lng >= bounds.west
  );
};

/**
 * How many places the map draws folded into clusters inside `bounds`: the sum
 * of the in-view clusters' counts (F-12, FR-6). The list cannot name them (a
 * cluster carries a count, not its places), but "In view" counts them, so the
 * count agrees with the pins until 5B moves the renderer onto tiles (J-35).
 */
export function clusteredInView(
  items: readonly MapDataItem[],
  bounds: MapBounds | null | undefined,
): number {
  let count = 0;
  for (const item of items) {
    if (!("is_cluster" in item)) continue;
    const [lng, lat] = item.cluster_center.coordinates;
    if (
      !bounds ||
      (lat <= bounds.north &&
        lat >= bounds.south &&
        lng <= bounds.east &&
        lng >= bounds.west)
    ) {
      count += item.cluster_count;
    }
  }
  return count;
}

/**
 * The places the map shows inside `bounds` (clusters are counts, not
 * places), nearest the origin first when there is one.
 */
export function placesInView(
  items: readonly MapDataItem[],
  bounds: MapBounds | null | undefined,
  origin?: UserLocation | null,
): PlaceResult[] {
  const places = items.filter(
    (item): item is PlaceResult =>
      !("is_cluster" in item) && (!bounds || inside(item, bounds)),
  );
  if (!origin) return places;
  return places
    .map((place) => ({ place, meters: metersBetween(origin, pointOf(place)) }))
    .sort((a, b) => a.meters - b.meters)
    .map(({ place }) => place);
}

/**
 * The quick look's index for the place it holds open, by id (F-193): the
 * list re-sorts on every location fix, so an index alone could swap the open
 * card for another place. Null when nothing is open or it left the list.
 */
export function quickLookIndex(
  places: readonly PlaceResult[],
  id: string | null,
): number | null {
  if (id === null) return null;
  const index = places.findIndex((place) => place.id === id);
  return index >= 0 ? index : null;
}

/**
 * Where Directions goes (Places-Place ruling 5): the street address when
 * there is one, else the pin's coordinates, and the button says so. MAP-5: a
 * street with no town could be in any city, so it goes by coordinates too.
 */
export function directionsOf(place: PlaceResult): {
  href: string;
  label: string;
} {
  const street = place.street_address?.trim();
  if (street && place.locality?.trim()) {
    const address = [street, place.locality, place.region]
      .filter((part): part is string => Boolean(part?.trim()))
      .join(", ");
    return {
      href: `https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(address)}`,
      label: "Directions",
    };
  }
  const [lng, lat] = place.location.coordinates;
  return {
    href: `https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(`${lat},${lng}`)}`,
    label: street ? "Directions" : "To the pin",
  };
}

/**
 * Where the map's list stands (H-18, STATES-2): `failed` while the last
 * places fetch failed, and loading only while an answer is still coming. A
 * search that failed, or that resolved to an address (the map flies there and
 * the search ends), is not loading: before H-18 its skeleton never cleared.
 */
export function listStatus({
  fetching,
  query,
  answeredQuery,
  error,
}: {
  fetching: boolean;
  /** The search as typed, trimmed; "" when not searching. */
  query: string;
  /** The query the last search results answer, if any. */
  answeredQuery: string | null;
  error: string | null;
}): { loading: boolean; failed: boolean } {
  const failed = error !== null && !fetching;
  const waiting =
    query !== "" && (answeredQuery ?? "").trim() !== query && error === null;
  return { loading: fetching || waiting, failed };
}

/** MAP-3: the one wording for a place that closed for good. */
export const CLOSED_FOR_GOOD = "Permanently closed";

/** The words when the place is known to be closed for good, else null. */
export const closedWords = (place: PlaceResult): string | null =>
  place.closed_permanently === true ? CLOSED_FOR_GOOD : null;

/** What a row needs of the viewer's rank (`core/place-ranks.ts`). */
type RowRank = { readonly rank: number; readonly band: Band | null };

/**
 * The row's meta line (R8 L4-04, kit-rules § 4): the band word first when
 * the place is ranked, then its kind, then how far: "Outstanding · Cocktail
 * bar · 35 m". A closed place says so first (MAP-3).
 */
export function placeMeta(
  place: PlaceResult,
  origin: UserLocation | null | undefined,
  rank?: RowRank | null,
  units: Units = "km",
): string {
  const band = rank?.band ? bandName(rank.band) : null;
  return [closedWords(place), band, placeWhere(place, origin, units)]
    .filter((part): part is string => part !== null)
    .join(" · ");
}

/**
 * A row's accessible name (Map board accessibility table): "{name}, {band},
 * #{rank}, {kind}, {distance}", leaving out what the place lacks.
 */
export function placeRowLabel(
  place: PlaceResult,
  origin: UserLocation | null | undefined,
  rank?: RowRank | null,
  units: Units = "km",
): string {
  const meters = distanceTo(place, origin);
  return [
    place.name,
    closedWords(place),
    rank?.band ? bandName(rank.band) : null,
    rank ? `#${rank.rank}` : null,
    categoryWords(place.primary_category),
    meters === null ? null : distanceWords(meters, units),
  ]
    .filter((part): part is string => part !== null)
    .join(", ");
}

/**
 * How near the first search group reaches (Map board `search`), per unit
 * (FR-13): a clean threshold each, "Within 2 km" or "Within 1 mi".
 */
export const NEAR: Readonly<Record<Units, { meters: number; title: string }>> =
  {
    km: { meters: 2000, title: "Within 2 km" },
    mi: { meters: 1609.344, title: "Within 1 mi" },
  };

/** The kilometre reach, kept for callers that measure in metres. */
export const NEAR_METERS = NEAR.km.meters;

export type PlaceGroup = {
  /** "Within 2 km" (or "Within 1 mi"), "Farther away"; null for one run. */
  readonly title: string | null;
  readonly places: readonly PlaceResult[];
};

const words = (text: string): string[] =>
  text
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .split(/[^\p{L}\p{N}]+/u)
    .filter((word) => word !== "");

/**
 * MAP-8: whether `query` names this place: its exact name, or every word of
 * a query of two or more. One word ("coffee") is as likely a kind, so it
 * counts only as the whole name.
 */
export function namesPlace(place: PlaceResult, query: string): boolean {
  const asked = words(query);
  if (asked.length === 0) return false;
  const name = words(place.name);
  if (asked.join(" ") === name.join(" ")) return true;
  return asked.length > 1 && asked.every((word) => name.includes(word));
}

/**
 * Search hits as both lists show them (MAP-8, MAP-9): the ones the query
 * names first, then the rest, each nearest first.
 */
export function orderHits(
  places: readonly PlaceResult[],
  origin: UserLocation | null | undefined,
  query: string,
): PlaceResult[] {
  const near = sortPlaces(places, "nearest", origin);
  return [
    ...near.filter((place) => namesPlace(place, query)),
    ...near.filter((place) => !namesPlace(place, query)),
  ];
}

/** The hits the query names as a group of their own, when others follow. */
function splitBestMatch(
  places: readonly PlaceResult[],
  query: string,
): { best: PlaceGroup[]; rest: readonly PlaceResult[] } {
  const named = places.filter((place) => namesPlace(place, query));
  if (named.length === 0 || named.length === places.length) {
    return { best: [], rest: places };
  }
  return {
    best: [{ title: "Best match", places: named }],
    rest: places.filter((place) => !named.includes(place)),
  };
}

/** How far from the nearest hit another still shares its map (MAP-2). */
export const HITS_REACH_METERS = 50_000;

/**
 * MAP-2: the hits Show on map frames: all of them when they share a region,
 * else the ones around the nearest, so the map never opens on half a country.
 */
export function hitsToFrame(
  places: readonly PlaceResult[],
  origin: UserLocation | null | undefined,
): PlaceResult[] {
  const first = sortPlaces(places, "nearest", origin)[0];
  if (first === undefined) return [];
  return places.filter(
    (place) =>
      metersBetween(pointOf(first), pointOf(place)) <= HITS_REACH_METERS,
  );
}

/**
 * Search results grouped by distance (PLC-16): "Within 2 km" ("Within 1 mi"
 * in miles, FR-13), then "Farther away", each nearest first. Without a position, one run in the search's own
 * order. The places `query` names come first (MAP-8). An empty group is
 * left out.
 */
export function searchGroups(
  places: readonly PlaceResult[],
  origin: UserLocation | null | undefined,
  units: Units = "km",
  query = "",
): PlaceGroup[] {
  const reach = NEAR[units];
  if (!origin) return places.length > 0 ? [{ title: null, places }] : [];
  const { best, rest } = splitBestMatch(
    orderHits(places, origin, query),
    query,
  );
  const measured = rest
    .map((place) => ({ place, meters: metersBetween(origin, pointOf(place)) }))
    .sort((a, b) => a.meters - b.meters);
  const near = measured.filter((m) => m.meters <= reach.meters);
  const far = measured.filter((m) => m.meters > reach.meters);
  return [
    ...best,
    { title: reach.title, places: near.map((m) => m.place) },
    { title: "Farther away", places: far.map((m) => m.place) },
  ].filter((group) => group.places.length > 0);
}

/** Search Google Maps for what found nothing here (PLC-19). */
export function googleMapsSearchHref(query: string): string {
  return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(query)}`;
}

/** The panel's orders (Map-desktop `sort-open`); see `desktop/map-desk.tsx`. */
export type PlaceOrder = "nearest" | "rank" | "name";

/**
 * The panel's rows in an order (DSB-13): Nearest (without a position, the
 * order they came in), By rank (ranked places by rank, then the rest
 * nearest first), or Name (A to Z, the locale's way). Never sorts in place.
 */
export function sortPlaces(
  places: readonly PlaceResult[],
  order: PlaceOrder,
  origin: UserLocation | null | undefined,
  ranks: ReadonlyMap<string, RowRank> = new Map(),
): PlaceResult[] {
  const meters = (place: PlaceResult) =>
    distanceTo(place, origin) ?? Number.POSITIVE_INFINITY;
  const byDistance = (a: PlaceResult, b: PlaceResult) => {
    const d = meters(a) - meters(b);
    return Number.isNaN(d) ? 0 : d;
  };
  const rows = [...places];
  if (order === "name") {
    return rows.sort((a, b) =>
      a.name.localeCompare(b.name, undefined, { sensitivity: "base" }),
    );
  }
  if (order === "rank") {
    return rows.sort((a, b) => {
      const ra = ranks.get(a.id)?.rank ?? Number.POSITIVE_INFINITY;
      const rb = ranks.get(b.id)?.rank ?? Number.POSITIVE_INFINITY;
      return ra !== rb ? ra - rb : byDistance(a, b);
    });
  }
  return origin ? rows.sort(byDistance) : rows;
}

/**
 * Search hits split by the map's view (Map-desktop `search`): "In view",
 * then "Beyond this view", under the places `query` names (MAP-8). Without
 * bounds, one run. An empty group is left out.
 */
export function searchViewGroups(
  places: readonly PlaceResult[],
  bounds: MapBounds | null | undefined,
  query = "",
): PlaceGroup[] {
  if (!bounds) return places.length > 0 ? [{ title: null, places }] : [];
  const { best, rest } = splitBestMatch(places, query);
  return [
    ...best,
    { title: "In view", places: rest.filter((p) => inside(p, bounds)) },
    {
      title: "Beyond this view",
      places: rest.filter((p) => !inside(p, bounds)),
    },
  ].filter((group) => group.places.length > 0);
}

/**
 * How long the map waits on a place search (H5C-mapbe-2): the api's 15 s
 * actor budget, plus the trip.
 */
export const SEARCH_TIMEOUT_MS = 20_000;

/** What a search that outlasted {@link SEARCH_TIMEOUT_MS} says. */
export const SEARCH_TIMEOUT_MESSAGE = "The search took too long. Try again.";

/**
 * `work`, or a rejection with `message` after `ms` (DSB-14): a search that
 * never answers ends in the error frame, not a spinner for good.
 */
export function withTimeout<T>(
  work: Promise<T>,
  ms: number,
  message: string = SEARCH_TIMEOUT_MESSAGE,
): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error(message)), ms);
  });
  return Promise.race([work, timeout]).finally(() => clearTimeout(timer));
}
