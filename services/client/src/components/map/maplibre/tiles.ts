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
  MAP_FILTER_TIMEOUT_HEADER,
  type MapFilters,
  PLACES_LAYER,
} from "@cellar-assistant/contracts/map-tiles";
import type { AddProtocolAction, VectorSourceSpecification } from "maplibre-gl";
import { useSyncExternalStore } from "react";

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
 * value, `kinds` comma-separated. Keys sorted and empty filters dropped, so equal filters give an
 * equal URL (and MapLibre's tile cache can tell them apart from others).
 */
export const placesTileQuery = (filters: TileFilters = {}): string => {
  const params = new URLSearchParams();
  const categories = [...(filters.categories ?? [])].sort();
  if (categories.length > 0) params.set("categories", categories.join(","));
  // FR-8 / F-30: the kind chips, matched by primary-category kind; alone,
  // they read the index's counts at z ≤ 12.
  const kinds = Array.from(new Set(filters.kinds ?? [])).sort();
  if (kinds.length > 0) params.set("kinds", kinds.join(","));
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
  tiles: [placesTileFetchUrl(placesTileUrl(origin, filters))],
  minzoom: 0,
  maxzoom: PLACES_TILE_MAX_ZOOM,
  promoteId: {
    [PLACES_TILE_LAYERS.places]: "id",
    [PLACES_TILE_LAYERS.clusters]: "id",
  },
});

/* -- F-29: the filter timeout (FR-8) ---------------------------------------- */

/**
 * The MapLibre protocol the places source fetches through once registered:
 * MapLibre loads tiles in a worker, where no one sees a response's headers,
 * while a protocol's loader runs on the page. It fetches the same URL over
 * http(s) and notes `x-map-filter-timeout` (FR-8), so the map can say "zoom
 * in" instead of drawing nothing.
 */
export const PLACES_TILE_PROTOCOL = "ca-places";

let protocolRegistered = false;

/** The URL MapLibre is given: through {@link PLACES_TILE_PROTOCOL} once it is registered, else the plain one. */
export const placesTileFetchUrl = (url: string): string =>
  protocolRegistered
    ? url.replace(/^https?:\/\//, `${PLACES_TILE_PROTOCOL}://`)
    : url;

/** A protocol URL back to http(s), in the page's own scheme. */
export const placesTileHttpUrl = (url: string, scheme: string): string =>
  url.startsWith(`${PLACES_TILE_PROTOCOL}://`)
    ? `${scheme}//${url.slice(PLACES_TILE_PROTOCOL.length + 3)}`
    : url;

/** A tile response that failed, with its status, as MapLibre's own loader reports one. */
export class PlacesTileError extends Error {
  constructor(
    readonly status: number,
    readonly url: string,
  ) {
    super(`places tile ${status}`);
  }
}

/**
 * The protocol's loader: fetch the tile over http(s), note whether the
 * server gave up on its filter, hand MapLibre the bytes (none for a 204 or
 * a timed-out tile). A failed response throws and notes nothing.
 */
export const loadPlacesTile =
  (
    fetchTile: typeof fetch = fetch,
    scheme: () => string = () => window.location.protocol,
  ): AddProtocolAction =>
  async (params, abort) => {
    const url = placesTileHttpUrl(params.url, scheme());
    const response = await fetchTile(url, {
      signal: abort.signal,
      credentials: "same-origin",
    });
    if (!response.ok) throw new PlacesTileError(response.status, url);
    notePlacesTile(
      url,
      response.headers.get(MAP_FILTER_TIMEOUT_HEADER) === "1",
    );
    const data =
      response.status === 204
        ? new ArrayBuffer(0)
        : await response.arrayBuffer();
    return { data };
  };

/** Registers the loader on MapLibre, once. */
export const registerPlacesTileProtocol = (lib: {
  addProtocol: (name: string, load: AddProtocolAction) => void;
}): void => {
  if (protocolRegistered) return;
  lib.addProtocol(PLACES_TILE_PROTOCOL, loadPlacesTile());
  protocolRegistered = true;
};

// The map's chunk loads this module before MapLibre draws, and the places
// source is built only after the map has loaded, so the protocol is there by
// then. Dynamic, so neither the server nor a hook's chunk bundles MapLibre.
if (typeof window !== "undefined" && typeof document !== "undefined") {
  void import("maplibre-gl")
    .then((lib) => registerPlacesTileProtocol(lib))
    .catch(() => undefined);
}

/**
 * The tiles whose filtered read timed out, by `z/x/y`, with the zoom and
 * query each was asked at. A tile is dropped when it comes back without the
 * header; every one is dropped when a tile at another zoom or with other
 * filters comes back without it (the map has moved on: zoomed in, or the
 * filter changed).
 */
const timedOut = new Map<string, { z: number; query: string }>();
const listeners = new Set<() => void>();

const tileOfUrl = (
  url: string,
): { key: string; z: number; query: string } | null => {
  const at = url.indexOf(`${PLACES_TILE_URL_TEMPLATE.split("{z}")[0]}`);
  if (at < 0) return null;
  const rest = url.slice(at + PLACES_TILE_URL_TEMPLATE.split("{z}")[0].length);
  const match = /^(\d+)\/(\d+)\/(\d+)\.mvt(\?.*)?$/.exec(rest);
  if (match === null) return null;
  const [, z = "", x = "", y = "", query = ""] = match;
  return { key: `${z}/${x}/${y}${query}`, z: Number(z), query };
};

/** F-29: note one tile's answer: timed out (the header) or not. */
export const notePlacesTile = (url: string, filterTimeout: boolean): void => {
  const tile = tileOfUrl(url);
  if (tile === null) return;
  const before = timedOut.size;
  if (filterTimeout) {
    timedOut.set(tile.key, { z: tile.z, query: tile.query });
  } else {
    timedOut.delete(tile.key);
    timedOut.forEach((at, key) => {
      if (at.z !== tile.z || at.query !== tile.query) timedOut.delete(key);
    });
  }
  if (before > 0 !== timedOut.size > 0) {
    listeners.forEach((listener) => {
      listener();
    });
  }
};

/** Whether a tile on the map timed out on its filter (FR-8). */
export const placesTileFilterTimedOut = (): boolean => timedOut.size > 0;

const subscribeTimeouts = (listener: () => void): (() => void) => {
  listeners.add(listener);
  return () => listeners.delete(listener);
};

/** Forgets every noted tile (tests, and a map that unmounts). */
export const resetPlacesTileTimeouts = (): void => {
  const had = timedOut.size > 0;
  timedOut.clear();
  if (had)
    listeners.forEach((listener) => {
      listener();
    });
};

/**
 * F-29: true while the server has given up on the map's filter somewhere on
 * screen: the map then says "Too many places for this filter here: zoom in"
 * (Map board `too-many`).
 */
export function usePlacesTileFilterTimeout(): boolean {
  return useSyncExternalStore(
    subscribeTimeouts,
    placesTileFilterTimedOut,
    () => false,
  );
}
