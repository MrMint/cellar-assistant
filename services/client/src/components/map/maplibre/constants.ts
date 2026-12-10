/**
 * Shared constants for MapLibre map layers.
 * Single source of truth for layer and source IDs used across
 * MapLibreRenderer, PlacesTileLayers, SelectedPlaceLayer and
 * useMapInteraction.
 */

/** All layer IDs in render order (bottom to top) */
export const LAYER_IDS = {
  /**
   * The places tiles (J-35): the names under everything (F-179: placed last,
   * so a name gives way to every mark), clusters, the selected ring, marks,
   * badges.
   */
  PLACE_LABELS: "place-labels",
  CLUSTER_LABELS: "place-cluster-labels",
  CLUSTERS: "place-clusters",
  SELECTED_RING: "place-selected-ring",
  PLACES: "place-pins",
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
  LAYER_IDS.PLACES,
  // F-179: a place's name opens that place. It is on the places source
  // layer, so the click reads the same `id` its mark does. A cluster's name
  // is not a target: the cluster's id is a cell, not a place.
  LAYER_IDS.PLACE_LABELS,
  LAYER_IDS.CLUSTERS,
  LAYER_IDS.SELECTED_PIN,
  LAYER_IDS.SEARCH_HITS,
] as const;

/** GeoJSON source IDs */
export const SOURCE_IDS = {
  SELECTED_PLACE: "selected-place",
  SEARCH_HITS: "search-hits",
  USER_LOCATION: "user-location",
  PLAN: "plan",
} as const;
