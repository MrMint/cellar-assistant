/**
 * The places vector-tile source (phase 5A MC-tiles).
 *
 * The map's pins and clusters as MapLibre vector tiles, drawn per viewer by
 * `MapActor.tile` and fetched through the Next route
 * `/api/tiles/places/{z}/{x}/{y}.mvt` (cookie → bearer, L29). Two source
 * layers:
 *
 * - `places`: one point per place, properties `id`, `name`, `kind`, `band`,
 *   `rating`, `ratingCount`, `photoId`, `mine`, `reviewStatus` (a null
 *   property is absent);
 * - `clusters`: at zoom ≤ `CLUSTER_MAX_ZOOM`, one point per grid cell holding
 *   two or more places, properties `id` and `count`. The count is exact, and
 *   it equals what `Query.mapInView`'s `totalCount` counts for the same box.
 *
 * `MapLibreRenderer` does not use this yet: 5B's map stream (J-35) switches it
 * over, against the boards.
 */

import {
  CLUSTER_MAX_ZOOM,
  CLUSTERS_LAYER,
  type MapFilters,
  PLACES_LAYER,
} from "@cellar-assistant/contracts/map-tiles";
import type { VectorSourceSpecification } from "maplibre-gl";

// The subpath, never the barrel: the barrel would bundle `node:crypto`
// (`image-inputs.test.ts`).
export { CLUSTER_MAX_ZOOM, type MapFilters };

/**
 * The tile route's query: the filters, plus the list the map was opened from
 * (`/map?list=`, FR-16). `fromListId` is not a filter: the pins' rank and
 * band read on that list, so a pin's "#1" is the place card's "#1 on L".
 */
export type TileFilters = MapFilters & { readonly fromListId?: string | null };

/** The browser-facing URL template, relative to the app's origin. */
export const PLACES_TILE_URL_TEMPLATE = "/api/tiles/places/{z}/{x}/{y}.mvt";

/** The source id a map should register this source under. */
export const PLACES_TILE_SOURCE_ID = "places-tiles";

/** The two source layers a style layer names as its `source-layer`. */
export const PLACES_TILE_LAYERS = {
  places: PLACES_LAYER,
  clusters: CLUSTERS_LAYER,
} as const;

/**
 * Tiles past this zoom are over-zoomed from it: above `CLUSTER_MAX_ZOOM`
 * every place is already its own point, so deeper tiles would only re-send
 * the same points.
 */
export const PLACES_TILE_MAX_ZOOM = CLUSTER_MAX_ZOOM + 1;

/**
 * The filters as the tile route's query string: `categories` and
 * `tierListIds` comma-separated, `minRating` a number, `visitStatus` the enum
 * value. Keys sorted and empty filters dropped, so equal filters give an
 * equal URL (and MapLibre's tile cache can tell them apart from others).
 */
export const placesTileQuery = (filters: TileFilters = {}): string => {
  const params = new URLSearchParams();
  const categories = [...(filters.categories ?? [])].sort();
  if (categories.length > 0) params.set("categories", categories.join(","));
  const from = filters.fromListId?.trim() ?? "";
  if (from !== "") params.set("fromListId", from);
  if (filters.minRating != null) {
    params.set("minRating", String(filters.minRating));
  }
  const tierListIds = [...(filters.tierListIds ?? [])].sort();
  if (tierListIds.length > 0) params.set("tierListIds", tierListIds.join(","));
  if (filters.visitStatus != null) {
    params.set("visitStatus", filters.visitStatus);
  }
  const query = params.toString();
  return query === "" ? "" : `?${query}`;
};

/**
 * The tile URL for `filters`. MapLibre fetches tiles from a worker, so the URL
 * must be absolute: pass `window.location.origin`.
 */
export const placesTileUrl = (origin: string, filters?: TileFilters): string =>
  `${origin.replace(/\/$/, "")}${PLACES_TILE_URL_TEMPLATE}${placesTileQuery(filters)}`;

/**
 * The vector source. `promoteId` makes each feature's `id` property its
 * feature id, so `setFeatureState` (selection, hover) works on both layers.
 */
export const placesTileSource = (
  origin: string,
  filters?: TileFilters,
): VectorSourceSpecification => ({
  type: "vector",
  tiles: [placesTileUrl(origin, filters)],
  minzoom: 0,
  maxzoom: PLACES_TILE_MAX_ZOOM,
  promoteId: {
    [PLACES_TILE_LAYERS.places]: "id",
    [PLACES_TILE_LAYERS.clusters]: "id",
  },
});
