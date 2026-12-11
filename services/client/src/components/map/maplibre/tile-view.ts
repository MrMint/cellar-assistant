/**
 * What the places tiles draw in view, and the list that must agree with it
 * (FR-6, F-12): "In view" counts the places the map shows inside the view,
 * each point once and each cluster by its count, whatever the list can name.
 * The tiles and `Query.mapInView` share one predicate (MC-tiles), so this
 * count is the one `mapInView.totalCount` gives for the same box.
 */

import { chipKinds, kindCategories } from "../config/kind-categories";
import { mapItemTypesToCategories } from "../config/scoring";
import type { FilterKind, PlaceKind } from "../core/map-places";
import type { ItemType, MapBounds, PlaceResult, VisitStatus } from "../types";
import { kindOfCategory, passesKinds } from "./pin-art";
import type { TileFilters } from "./tiles";

/** One rendered tile feature, read off `querySourceFeatures`. */
export type TileFeature =
  | {
      readonly layer: "places";
      readonly id: string;
      readonly lng: number;
      readonly lat: number;
      readonly kind?: string;
    }
  | {
      readonly layer: "clusters";
      readonly id: string;
      readonly lng: number;
      readonly lat: number;
      readonly count: number;
    };

export type TileView = {
  /** The places drawn as their own point in view, after the kind chips. */
  readonly pointIds: ReadonlySet<string>;
  /** How many places the clusters in view hold (drawn whatever the chips). */
  readonly clustered: number;
  /** Points in view by kind, before the kind chips. */
  readonly counts: Readonly<Record<PlaceKind, number>>;
};

const inside = (f: { lng: number; lat: number }, b: MapBounds): boolean =>
  f.lat <= b.north && f.lat >= b.south && f.lng <= b.east && f.lng >= b.west;

/**
 * The view from the features MapLibre holds: a feature appears once per tile
 * that buffers it, so each id counts once; only those inside `bounds` count.
 */
export function tileViewIn(
  features: readonly TileFeature[],
  bounds: MapBounds,
  kinds: readonly FilterKind[],
): TileView {
  const seen = new Set<string>();
  const pointIds = new Set<string>();
  const counts: Record<PlaceKind, number> = {
    coffee: 0,
    food: 0,
    bar: 0,
    other: 0,
  };
  let clustered = 0;
  for (const feature of features) {
    const key = `${feature.layer}:${feature.id}`;
    if (seen.has(key) || !inside(feature, bounds)) continue;
    seen.add(key);
    if (feature.layer === "clusters") {
      clustered += feature.count;
      continue;
    }
    counts[kindOfCategory(feature.kind)] += 1;
    if (passesKinds(feature.kind, kinds)) pointIds.add(feature.id);
  }
  return { pointIds, clustered, counts };
}

/**
 * The tile route's filters for the map's own (the same mapping `mapBrowse`
 * gets in `actions.ts`): item types as categories, the minimum rating, the
 * lists, and one visit status. On a `/map?list=<id>` link, `fromListId`
 * names that list (FR-16, C-3): with Near on the list filter goes, and the
 * pins still rank on the list the card ranks on. The kind chips go to the
 * server as `kinds` (FR-8, F-30): a place passes by its primary category's
 * kind, the kind its pin shows, and at z ≤ 12 the chips alone read the
 * index's counts. Item types narrow by `categories`; when they share no
 * category with the chips, the chips win (the filter last touched).
 */
export function tileFiltersFor({
  itemTypes,
  kinds = [],
  minRating,
  visitStatuses,
  tierListIds,
  fromListId = null,
}: {
  itemTypes: readonly ItemType[];
  /** The kind chips (Coffee, Food, …); none is every kind. */
  kinds?: readonly FilterKind[];
  minRating: number | undefined;
  visitStatuses: readonly VisitStatus[];
  tierListIds: readonly string[];
  fromListId?: string | null;
}): TileFilters {
  const only = visitStatuses.length === 1 ? visitStatuses[0] : undefined;
  const fromTypes = mapItemTypesToCategories([...itemTypes]) ?? [];
  const fromChips = kindCategories(kinds);
  const sharesNothing =
    fromChips !== undefined &&
    fromTypes.length > 0 &&
    !fromTypes.some((c) => fromChips.includes(c));
  return {
    categories: fromTypes.length > 0 && !sharesNothing ? fromTypes : null,
    kinds: chipKinds(kinds) ?? null,
    minRating: minRating ?? null,
    tierListIds: tierListIds.length > 0 ? tierListIds : null,
    visitStatus: only === "visited" || only === "unvisited" ? only : null,
    ...(fromListId ? { fromListId } : {}),
  };
}

/** A tile feature as MapLibre hands it over (`querySourceFeatures`). */
type RawFeature = {
  readonly sourceLayer?: string;
  readonly geometry: { readonly type: string; readonly coordinates?: unknown };
  readonly properties: Readonly<Record<string, unknown>> | null;
};

const pointOf = (geometry: RawFeature["geometry"]): [number, number] | null => {
  if (geometry.type !== "Point" || !Array.isArray(geometry.coordinates)) {
    return null;
  }
  const [lng, lat] = geometry.coordinates as unknown[];
  return typeof lng === "number" && typeof lat === "number" ? [lng, lat] : null;
};

/** A raw feature → a `TileFeature`, or null for anything else. */
export function tileFeatureOf(raw: RawFeature): TileFeature | null {
  const at = pointOf(raw.geometry);
  const props = raw.properties ?? {};
  const id = props.id;
  if (at === null || typeof id !== "string") return null;
  const [lng, lat] = at;
  if (raw.sourceLayer === "clusters") {
    const count = Number(props.count);
    return Number.isFinite(count)
      ? { layer: "clusters", id, lng, lat, count }
      : null;
  }
  if (raw.sourceLayer !== "places") return null;
  return {
    layer: "places",
    id,
    lng,
    lat,
    kind: typeof props.kind === "string" ? props.kind : undefined,
  };
}

const numberOr = (value: unknown): number | undefined =>
  typeof value === "number" && Number.isFinite(value) ? value : undefined;

/**
 * A tapped point's place, from the tile alone (a place the list has not
 * fetched): enough for the quick look and the sheet, which fetch the rest
 * by id.
 */
export function placeFromTile(
  props: Readonly<Record<string, unknown>>,
  at: readonly [number, number],
): PlaceResult | null {
  const id = props.id;
  if (typeof id !== "string") return null;
  const kind = typeof props.kind === "string" ? props.kind : "";
  const status =
    typeof props.reviewStatus === "string"
      ? props.reviewStatus.toUpperCase()
      : "";
  return {
    id,
    name: typeof props.name === "string" ? props.name : "",
    primary_category: kind,
    categories: kind === "" ? [] : [kind],
    location: { coordinates: [at[0], at[1]] },
    rating: numberOr(props.rating),
    rating_count: numberOr(props.ratingCount),
    my_band: numberOr(props.band),
    review_status:
      status === "PENDING" || status === "REJECTED" || status === "APPROVED"
        ? status
        : undefined,
  };
}
