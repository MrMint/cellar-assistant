/**
 * The places tiles' style layers (J-35, Map board § Components), as data:
 * clusters, the selected ring, the marks with their names, and the
 * want-to-try badges. `PlacesTileLayers` mounts them; the tests read them.
 *
 * Every mark is always drawn (`icon-allow-overlap`): the counts count what
 * is on the map (W-2, FR-6). A name that would cover another mark or name is
 * left out and the mark stays (`text-optional`).
 */
import type {
  CircleLayerSpecification,
  ExpressionSpecification,
  FilterSpecification,
  SymbolLayerSpecification,
} from "maplibre-gl";
import type { FilterKind } from "../core/map-places";
import { LAYER_IDS } from "./constants";
import type { MapPalette } from "./palette";
import {
  CLUSTER_LABEL,
  clusterImageExpression,
  kindsFilter,
  labelOffsetExpression,
  PLACE_LABEL,
  pinImageName,
  placeImageExpression,
  placeOpacityExpression,
  placeSortKey,
  wantToGoFilter,
} from "./pin-art";
import { PLACES_TILE_LAYERS, PLACES_TILE_SOURCE_ID } from "./tiles";

/**
 * The CARTO styles' own bold label stack (positron and dark-matter
 * style.json, Dec 2026), which their glyph server serves and the basemap's
 * labels already load. A stack the server lacks 404s (H5-127).
 */
export const LABEL_FONT = [
  "Montserrat SemiBold",
  "Open Sans Bold",
  "Noto Sans Regular",
  "Noto Sans CJK JP Regular",
];

const SELECTED: ExpressionSpecification = [
  "boolean",
  ["feature-state", "selected"],
  false,
];

export type PlacesLayerOptions = {
  palette: MapPalette;
  kinds: readonly FilterKind[];
  wantToGo: ReadonlySet<string>;
};

export function placesLayers({
  palette,
  kinds,
  wantToGo,
}: PlacesLayerOptions): {
  clusters: SymbolLayerSpecification;
  selectedRing: CircleLayerSpecification;
  places: SymbolLayerSpecification;
  wantBadges: SymbolLayerSpecification;
} {
  const kind = kindsFilter(kinds);
  const placesFilter = (kind ?? ["boolean", true]) as FilterSpecification;
  const source = PLACES_TILE_SOURCE_ID;

  return {
    clusters: {
      id: LAYER_IDS.CLUSTERS,
      type: "symbol",
      source,
      "source-layer": PLACES_TILE_LAYERS.clusters,
      layout: {
        // The count is in the sprite (F-144: touching discs never mix digits).
        "icon-image": clusterImageExpression(),
        "icon-allow-overlap": true,
        "text-field": CLUSTER_LABEL,
        "text-font": LABEL_FONT,
        "text-size": 12,
        "text-variable-anchor": ["right", "left", "top", "bottom"],
        "text-radial-offset": 1.6,
        "text-justify": "auto",
        "text-max-width": 8,
        "text-optional": true,
      },
      paint: {
        "text-color": palette.label,
        "text-halo-color": palette.halo,
        "text-halo-width": 1.5,
      },
    },
    selectedRing: {
      id: LAYER_IDS.SELECTED_RING,
      type: "circle",
      source,
      "source-layer": PLACES_TILE_LAYERS.places,
      filter: placesFilter,
      paint: {
        "circle-radius": [
          "case",
          [
            "all",
            [">=", ["coalesce", ["get", "band"], 0], 1],
            ["has", "photoId"],
          ],
          26,
          [">=", ["coalesce", ["get", "band"], 0], 1],
          20,
          18,
        ],
        "circle-color": palette.selected,
        "circle-opacity": 0,
        "circle-stroke-width": 2,
        "circle-stroke-color": palette.selected,
        "circle-stroke-opacity": ["case", SELECTED, 1, 0],
      },
    },
    places: {
      id: LAYER_IDS.PLACES,
      type: "symbol",
      source,
      "source-layer": PLACES_TILE_LAYERS.places,
      filter: placesFilter,
      layout: {
        "icon-image": placeImageExpression(),
        "icon-allow-overlap": true,
        "symbol-sort-key": placeSortKey(),
        "text-field": PLACE_LABEL,
        "text-font": LABEL_FONT,
        "text-size": 12,
        "text-variable-anchor": ["right", "left", "top", "bottom"],
        "text-radial-offset": labelOffsetExpression(),
        "text-justify": "auto",
        "text-max-width": 8,
        "text-optional": true,
      },
      paint: {
        "icon-opacity": placeOpacityExpression(),
        "text-opacity": placeOpacityExpression(),
        "text-color": palette.label,
        "text-halo-color": palette.halo,
        "text-halo-width": 1.5,
      },
    },
    wantBadges: {
      id: LAYER_IDS.WANT_BADGES,
      type: "symbol",
      source,
      "source-layer": PLACES_TILE_LAYERS.places,
      filter: (kind
        ? ["all", kind, wantToGoFilter(wantToGo)]
        : wantToGoFilter(wantToGo)) as FilterSpecification,
      layout: {
        "icon-image": pinImageName({ kind: "want" }),
        "icon-offset": [11, -11],
        "icon-allow-overlap": true,
        "icon-ignore-placement": true,
      },
    },
  };
}
