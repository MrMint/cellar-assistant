/**
 * Shared constants for MapLibre map layers.
 * Single source of truth for layer and source IDs used across
 * MapLibreRenderer, PlacesTileLayers, SelectedPlaceLayer and
 * useMapInteraction.
 */

/** All layer IDs in render order (bottom to top) */
export const LAYER_IDS = {
  /** The places tiles (J-35): clusters, the selected ring, marks, badges. */
  CLUSTERS: "place-clusters",
  SELECTED_RING: "place-selected-ring",
  PLACES: "place-pins",
  WANT_BADGES: "place-want-badges",
  /** A selected place the tiles do not draw (a search hit elsewhere). */
  SELECTED_PIN: "selected-pin",
  /** A search's hits on the map (Map board `search-map`). */
  SEARCH_HITS: "search-hits",
  USER_LOCATION_PULSE: "user-location-pulse",
  USER_LOCATION_DOT: "user-location-dot",
} as const;

/** Layer IDs that respond to click/hover interactions */
export const INTERACTIVE_LAYER_IDS = [
  LAYER_IDS.PLACES,
  LAYER_IDS.CLUSTERS,
  LAYER_IDS.SELECTED_PIN,
  LAYER_IDS.SEARCH_HITS,
] as const;

/** GeoJSON source IDs */
export const SOURCE_IDS = {
  SELECTED_PLACE: "selected-place",
  SEARCH_HITS: "search-hits",
  USER_LOCATION: "user-location",
} as const;
