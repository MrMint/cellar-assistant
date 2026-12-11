/**
 * Shared constants for MapLibre map layers.
 * Single source of truth for layer and source IDs used across
 * MapLibreRenderer, PlacesTileLayers, SelectedPlaceLayer and
 * useMapInteraction.
 */

/** All layer IDs in render order (bottom to top) */
export const LAYER_IDS = {
  /**
   * The places tiles (L17–L19), bottom to top: the tile's dots, a dot under
   * every named place (it shows when the place's pin does not fit), the
   * pins with their names (to z16, and from z16), the clusters' names and
   * the clusters, your places' names, the selected ring, your places,
   * badges. MapLibre places symbols from the top layer down, so your places
   * win the space, then the clusters, then the rest by `prio`.
   */
  DOTS: "place-dots-tile",
  PLACE_DOTS: "place-dots",
  PLACES_FULL: "place-pins-full",
  PLACES: "place-pins",
  CLUSTER_LABELS: "place-cluster-labels",
  CLUSTERS: "place-clusters",
  /** Your places' names. */
  PLACE_LABELS: "place-labels",
  SELECTED_RING: "place-selected-ring",
  /** Your places (prio 0): always drawn, never dots. */
  MINE: "place-mine",
  WANT_BADGES: "place-want-badges",
  /** Hovered and picked places, lit (Map-desktop `pin-hover`, `plan-select`). */
  PLACES_LIT: "place-pins-lit",
  /** A plan's route and its numbered stops (Map-desktop `plan`). */
  PLAN_LINE: "plan-line",
  PLAN_STOPS: "plan-stops",
  PLAN_STOP_NUMBERS: "plan-stop-numbers",
  /** A selected place the tiles do not draw (a search hit elsewhere). */
  SELECTED_PIN: "selected-pin",
  /** A search's hits on the map (Map board `search-map`). */
  SEARCH_HITS: "search-hits",
  USER_LOCATION_PULSE: "user-location-pulse",
  USER_LOCATION_DOT: "user-location-dot",
} as const;

/** Layer IDs that respond to click/hover interactions */
export const INTERACTIVE_LAYER_IDS = [
  // A lit mark is on top of its own mark: the pointer finds it first.
  LAYER_IDS.PLACES_LIT,
  LAYER_IDS.MINE,
  LAYER_IDS.PLACES,
  LAYER_IDS.PLACES_FULL,
  // F-179: a place's name opens that place. It is on the places source
  // layer, so the click reads the same `id` its mark does. A cluster's name
  // is not a target: the cluster's id is a cell, not a place. A dot is not a
  // target either (F-26): a tap that finds nothing opens the nearest place
  // within `DOT_TAP_PX`, named or not (`NEAREST_PLACE_LAYER_IDS`, C2-9).
  LAYER_IDS.PLACE_LABELS,
  LAYER_IDS.CLUSTERS,
  LAYER_IDS.SELECTED_PIN,
  LAYER_IDS.SEARCH_HITS,
] as const;

/**
 * The layers a tap that hit no mark searches for the nearest place (F-26).
 * C2-9: the `dots` layer too, so a tap on an unnamed place opens that place,
 * never a named one beside it.
 */
export const NEAREST_PLACE_LAYER_IDS = [
  LAYER_IDS.DOTS,
  LAYER_IDS.PLACE_DOTS,
  LAYER_IDS.PLACES,
  LAYER_IDS.PLACES_FULL,
  LAYER_IDS.MINE,
] as const;

/** GeoJSON source IDs */
export const SOURCE_IDS = {
  SELECTED_PLACE: "selected-place",
  SEARCH_HITS: "search-hits",
  USER_LOCATION: "user-location",
  PLAN: "plan",
} as const;
