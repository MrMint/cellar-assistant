/**
 * The places tiles' style layers (J-35, Map board § Components), as data:
 * clusters, the selected ring, the marks with their names, and the
 * want-to-try badges. `PlacesTileLayers` mounts them; the tests read them.
 *
 * Every mark is always drawn (`icon-allow-overlap`): the counts count what
 * is on the map (W-2, FR-6). A name that would cover another mark or name is
 * left out and the mark stays.
 *
 * F-179: the names are their own text-only layers, mounted under the marks
 * (`PLACES_LAYER_ORDER`). MapLibre places symbols from the top layer down,
 * so every disc and pin is in the collision index before any name is tried,
 * and a name never draws over a cluster's count or another place's pin.
 * Names in the marks' own layers were placed before the discs below them,
 * which then drew over them anyway, and a tap on such a name opened the
 * place it named, not the pin under the finger.
 */
import type {
  CircleLayerSpecification,
  ExpressionSpecification,
  FilterSpecification,
  SymbolLayerSpecification,
} from "maplibre-gl";
import type { FilterKind } from "../core/map-places";
import { LAYER_IDS } from "./constants";
import {
  clusterLabelOffsets,
  LABEL_PADDING_PX,
  LABEL_TEXT_PX,
  MARK_PADDING_PX,
  placeLabelOffsetExpression,
} from "./mark-size";
import type { MapPalette } from "./palette";
import {
  CLUSTER_LABEL,
  clusterImageExpression,
  kindsFilter,
  litImageExpression,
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
  /**
   * Places drawn lit (Map-desktop `pin-hover`, `plan-select`): the one the
   * pointer is on, here or on its row, and the picks.
   */
  lit?: readonly string[];
};

/** How much bigger a lit mark draws (Map-desktop `row-hover`: "scaled up"). */
export const LIT_SCALE = 1.15;

export type PlacesLayers = {
  placeLabels: SymbolLayerSpecification;
  clusterLabels: SymbolLayerSpecification;
  clusters: SymbolLayerSpecification;
  selectedRing: CircleLayerSpecification;
  places: SymbolLayerSpecification;
  lit: SymbolLayerSpecification;
  wantBadges: SymbolLayerSpecification;
};

/**
 * The order `PlacesTileLayers` mounts the layers in, bottom to top. The
 * names come first, under every mark: placed last, they give way to all of
 * them (F-179), and a tap where a mark and a name meet finds the mark.
 */
export const PLACES_LAYER_ORDER = [
  "placeLabels",
  "clusterLabels",
  "clusters",
  "selectedRing",
  "places",
  "lit",
  "wantBadges",
] as const satisfies readonly (keyof PlacesLayers)[];

export function placesLayers({
  palette,
  kinds,
  wantToGo,
  lit = [],
}: PlacesLayerOptions): PlacesLayers {
  const kind = kindsFilter(kinds);
  const placesFilter = (kind ?? ["boolean", true]) as FilterSpecification;
  const source = PLACES_TILE_SOURCE_ID;
  const labelPaint = {
    "text-color": palette.label,
    "text-halo-color": palette.halo,
    "text-halo-width": 1.5,
  };

  return {
    placeLabels: {
      id: LAYER_IDS.PLACE_LABELS,
      type: "symbol",
      source,
      "source-layer": PLACES_TILE_LAYERS.places,
      filter: placesFilter,
      layout: {
        "symbol-sort-key": placeSortKey(),
        "text-field": PLACE_LABEL,
        "text-font": LABEL_FONT,
        "text-size": LABEL_TEXT_PX,
        "text-padding": LABEL_PADDING_PX,
        // Per anchor, from the mark's sprite (`mark-size.ts`): a literal
        // smaller than the sprite hides every name (mapperf plan § Why).
        "text-variable-anchor-offset": placeLabelOffsetExpression(),
        "text-justify": "auto",
        "text-max-width": 8,
        "text-allow-overlap": false,
        "text-ignore-placement": false,
      },
      paint: { ...labelPaint, "text-opacity": placeOpacityExpression() },
    },
    clusterLabels: {
      id: LAYER_IDS.CLUSTER_LABELS,
      type: "symbol",
      source,
      "source-layer": PLACES_TILE_LAYERS.clusters,
      layout: {
        "text-field": CLUSTER_LABEL,
        "text-font": LABEL_FONT,
        "text-size": LABEL_TEXT_PX,
        "text-padding": LABEL_PADDING_PX,
        "text-variable-anchor-offset": clusterLabelOffsets(),
        "text-justify": "auto",
        "text-max-width": 8,
        "text-allow-overlap": false,
        "text-ignore-placement": false,
      },
      paint: labelPaint,
    },
    clusters: {
      id: LAYER_IDS.CLUSTERS,
      type: "symbol",
      source,
      "source-layer": PLACES_TILE_LAYERS.clusters,
      layout: {
        // The count is in the sprite (F-144: touching discs never mix digits).
        "icon-image": clusterImageExpression(),
        "icon-allow-overlap": true,
        // In the collision index, so no name lands on a disc (F-179).
        "icon-ignore-placement": false,
        "icon-padding": [MARK_PADDING_PX],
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
        // In the collision index, so no name lands on a pin (F-179).
        "icon-ignore-placement": false,
        "icon-padding": [MARK_PADDING_PX],
        "symbol-sort-key": placeSortKey(),
      },
      paint: {
        "icon-opacity": placeOpacityExpression(),
      },
    },
    lit: {
      id: LAYER_IDS.PLACES_LIT,
      type: "symbol",
      source,
      "source-layer": PLACES_TILE_LAYERS.places,
      filter: [
        "all",
        placesFilter,
        ["in", ["get", "id"], ["literal", [...lit]]],
      ] as FilterSpecification,
      layout: {
        "icon-image": litImageExpression(),
        "icon-size": LIT_SCALE,
        "icon-allow-overlap": true,
        // Lit over its own mark, and over its neighbours' names.
        "icon-ignore-placement": true,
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
