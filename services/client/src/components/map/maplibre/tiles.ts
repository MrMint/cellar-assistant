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
    forced: () => boolean = forcedFilterTimeout,
  ): AddProtocolAction =>
  async (params, abort) => {
    const url = placesTileHttpUrl(params.url, scheme());
    // F-35: the board harness's `too-many` state, with no fetch at all.
    if (forced() && isFilteredTileUrl(url)) {
      notePlacesTile(url, true);
      return { data: new ArrayBuffer(0), expires: TIMED_OUT_TILE_EXPIRES };
    }
    const response = await fetchTile(url, {
      signal: abort.signal,
      credentials: "same-origin",
    });
    if (!response.ok) throw new PlacesTileError(response.status, url);
    const filterTimeout =
      response.headers.get(MAP_FILTER_TIMEOUT_HEADER) === "1";
    const retried = wasTimedOut(url);
    notePlacesTile(url, filterTimeout);
    const data =
      response.status === 204 || filterTimeout
        ? new ArrayBuffer(0)
        : await response.arrayBuffer();
    if (filterTimeout) return { data, expires: TIMED_OUT_TILE_EXPIRES };
    if (retried) return { data, cacheControl: RECOVERED_TILE_CACHE_CONTROL };
    return { data };
  };

/* -- F-35: a forced timeout, for the board harness ------------------------- */

/**
 * F-35: `localStorage[FORCE_FILTER_TIMEOUT_KEY] = "1"` makes every filtered
 * tile answer as the server's filter timeout does, so the board harness can
 * shoot Map `too-many` (`storage ca-dev-map-filter-timeout = 1`) without a
 * database slow enough to time out. Client-only, so no server honours it.
 * Honoured only on a local host (localhost, 127.0.0.1, ::1, *.localhost):
 * the harness's client is a production build (`next start` in a container),
 * so `NODE_ENV` cannot tell it from the deployed app, and the host can.
 */
export const FORCE_FILTER_TIMEOUT_KEY = "ca-dev-map-filter-timeout";

/** A host only a machine's own browser reaches. */
export const isLocalHost = (host: string): boolean =>
  host === "localhost" ||
  host === "127.0.0.1" ||
  host === "[::1]" ||
  host === "::1" ||
  host.endsWith(".localhost");

/** Whether this page forces the filter timeout (F-35). */
export const forcedFilterTimeout = (
  where: { readonly hostname: string } | undefined = globalThis.location,
  storage: Pick<Storage, "getItem"> | undefined = globalThis.localStorage,
): boolean => {
  if (where === undefined || !isLocalHost(where.hostname)) return false;
  try {
    return storage?.getItem(FORCE_FILTER_TIMEOUT_KEY) === "1";
  } catch {
    return false;
  }
};

/**
 * A tile asked with a filter: one the server could time out on. `fromListId`
 * alone is not a filter (it only ranks the pins).
 */
export const isFilteredTileUrl = (url: string): boolean => {
  const at = url.indexOf("?");
  if (at < 0) return false;
  const params = new URLSearchParams(url.slice(at + 1));
  params.delete("fromListId");
  return params.size > 0;
};

/**
 * C2-3: a timed-out tile is an expired one, so MapLibre never keeps it as an
 * answer. A fixed date in the past makes MapLibre reload it while it is on
 * screen, backing off 1 s, 2 s, 4 s, … (`Tile.setExpiryData`: the same
 * expired date again doubles the wait), and drop it from its out-of-view
 * cache after the current wait, so a view that comes back to it asks again.
 * Epoch + 1 s, not 0: MapLibre reads an expiry time of 0 as none.
 */
export const TIMED_OUT_TILE_EXPIRES = new Date(1000).toUTCString();

/**
 * A tile that answers after timing out must say when it expires, or MapLibre
 * keeps the expired date it had and goes on reloading it. A year: in effect
 * never, as for every other tile, which carries no expiry at all.
 */
export const RECOVERED_TILE_CACHE_CONTROL = "max-age=31536000";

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

/* -- Which tiles are on screen (C2-3) --------------------------------------- */

/**
 * The places tiles MapLibre draws for a view: one zoom, an x range (unwrapped:
 * it may run past the antimeridian) and a y range, and the filter query they
 * are asked with. Mirrors MapLibre's own covering for a 512 px vector source:
 * the tile zoom is the map's zoom floored, clamped to the source's
 * `0…PLACES_TILE_MAX_ZOOM` (deeper views over-zoom the last tiles).
 */
export type PlacesTileView = {
  readonly z: number;
  readonly x0: number;
  readonly x1: number;
  readonly y0: number;
  readonly y1: number;
  readonly query: string;
};

const lngToX = (lng: number, n: number): number => ((lng + 180) / 360) * n;
const latToY = (lat: number, n: number): number => {
  const clamped = Math.max(-85.051129, Math.min(85.051129, lat));
  const r = (clamped * Math.PI) / 180;
  return ((1 - Math.log(Math.tan(r) + 1 / Math.cos(r)) / Math.PI) / 2) * n;
};

/** The tiles covering `bounds` at map zoom `zoom`, asked with `filters`. */
export const placesTileViewOf = (
  bounds: {
    readonly west: number;
    readonly east: number;
    readonly north: number;
    readonly south: number;
  },
  zoom: number,
  filters?: TileFilters,
): PlacesTileView => {
  const z = Math.max(0, Math.min(PLACES_TILE_MAX_ZOOM, Math.floor(zoom)));
  const n = 2 ** z;
  const yOf = (lat: number) =>
    Math.max(0, Math.min(n - 1, Math.floor(latToY(lat, n))));
  return {
    z,
    x0: Math.floor(lngToX(bounds.west, n)),
    // A bound exactly on a tile edge is the tile before it.
    x1: Math.ceil(lngToX(bounds.east, n)) - 1,
    y0: yOf(bounds.north),
    y1: yOf(bounds.south),
    query: placesTileQuery(filters),
  };
};

const inTileView = (
  tile: { z: number; x: number; y: number; query: string },
  view: PlacesTileView,
): boolean => {
  if (tile.z !== view.z || tile.query !== view.query) return false;
  if (tile.y < view.y0 || tile.y > view.y1) return false;
  const n = 2 ** view.z;
  if (view.x1 - view.x0 + 1 >= n) return true;
  // The first copy of the tile's x at or past x0 (the view may be wrapped).
  const k = Math.ceil((view.x0 - tile.x) / n);
  return tile.x + k * n <= view.x1;
};

/* -- The noted tiles --------------------------------------------------------- */

/**
 * The tiles whose filtered read timed out, by `z/x/y?query`. A tile is dropped
 * only when it comes back without the header; the notice reads which of them
 * are on screen ({@link setPlacesTileView}), so zooming or panning away hides
 * it and coming back shows it again.
 */
const timedOut = new Map<
  string,
  { z: number; x: number; y: number; query: string }
>();
let onScreen: PlacesTileView | null = null;
let shown = false;
const listeners = new Set<() => void>();

const tileOfUrl = (
  url: string,
): { key: string; z: number; x: number; y: number; query: string } | null => {
  const prefix = PLACES_TILE_URL_TEMPLATE.split("{z}")[0] ?? "";
  const at = url.indexOf(prefix);
  if (at < 0) return null;
  const rest = url.slice(at + prefix.length);
  const match = /^(\d+)\/(\d+)\/(\d+)\.mvt(\?.*)?$/.exec(rest);
  if (match === null) return null;
  const [, z = "", x = "", y = "", query = ""] = match;
  return {
    key: `${z}/${x}/${y}${query}`,
    z: Number(z),
    x: Number(x),
    y: Number(y),
    query,
  };
};

const computeShown = (): boolean => {
  const view = onScreen;
  if (view === null) return false;
  let any = false;
  timedOut.forEach((tile) => {
    if (inTileView(tile, view)) any = true;
  });
  return any;
};

const publish = (): void => {
  const next = computeShown();
  if (next === shown) return;
  shown = next;
  listeners.forEach((listener) => {
    listener();
  });
};

/** Whether the tile at `url` was last noted as timed out. */
const wasTimedOut = (url: string): boolean => {
  const tile = tileOfUrl(url);
  return tile !== null && timedOut.has(tile.key);
};

/** F-29: note one tile's answer: timed out (the header) or not. */
export const notePlacesTile = (url: string, filterTimeout: boolean): void => {
  const tile = tileOfUrl(url);
  if (tile === null) return;
  if (filterTimeout) {
    timedOut.set(tile.key, {
      z: tile.z,
      x: tile.x,
      y: tile.y,
      query: tile.query,
    });
  } else {
    timedOut.delete(tile.key);
  }
  publish();
};

/**
 * C2-3: the tiles on screen now, from the map each time it moves (`null`
 * when no places source is drawn). Noted tiles asked with other filters are
 * forgotten: a new filter set is a new source, which never asks for them again.
 */
export const setPlacesTileView = (view: PlacesTileView | null): void => {
  onScreen = view;
  if (view !== null) {
    timedOut.forEach((at, key) => {
      if (at.query !== view.query) timedOut.delete(key);
    });
  }
  publish();
};

/** Whether a tile on screen timed out on its filter (FR-8). */
export const placesTileFilterTimedOut = (): boolean => shown;

const subscribeTimeouts = (listener: () => void): (() => void) => {
  listeners.add(listener);
  return () => listeners.delete(listener);
};

/** Forgets every noted tile and the view (tests, and a map that unmounts). */
export const resetPlacesTileTimeouts = (): void => {
  timedOut.clear();
  onScreen = null;
  publish();
};

/**
 * F-29: true while the server has given up on the map's filter on a tile on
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

/** What {@link rereadPlaces} needs of a MapLibre map. */
type TileMap = {
  getSource: (id: string) => unknown;
  refreshTiles: (id: string) => void;
};

/**
 * MAP-10, MAP-4: a place added or ranked here shows on the list and as a pin
 * at once; both were read before it was. Tiles are never kept by the browser,
 * so asking again gets today's.
 */
export function rereadPlaces(
  map: TileMap | null | undefined,
  rereadList: () => void,
): void {
  rereadList();
  if (map?.getSource(PLACES_TILE_SOURCE_ID)) {
    map.refreshTiles(PLACES_TILE_SOURCE_ID);
  }
}
