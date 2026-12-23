/**
 * The places tiles' style layers (Map board § mapperf; L17–L19), as data.
 * `PlacesTileLayers` mounts them; the tests read them.
 *
 * - **Your places** (prio 0) are always drawn (`icon-allow-overlap`), never
 *   dots; where they crowd, the better rank draws on top (A168).
 * - **Clusters** (z ≤ 12) are always drawn; their words give way to your
 *   places' names and win over everything else (F-16).
 * - **Every other place** is a kind-tinted dot (F-26), and its pin draws over
 *   the dot where it fits, in `prio` order (F-27). Up to z16 a pin draws only
 *   where its name fits too; from z16 the pin alone has to fit and the name
 *   draws where it can (L17).
 *
 * MapLibre places symbols from the top layer down, and draws them bottom up,
 * so `PLACES_LAYER_ORDER` is both: what wins the space sits on top.
 */

import { DOTS_LAYER } from "@cellar-assistant/contracts/map-tiles";
import type * as GeoJSON from "geojson";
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
  DOT_RADIUS_PX,
  DOT_RIM_PX,
  LABEL_PADDING_PX,
  LABEL_TEXT_PX,
  MARK_HIT_PX,
  MARK_PADDING_PX,
  mineIconOffsetExpression,
  mineLabelOffsetExpression,
  PIN_DISC_PX,
  PIN_RIM_PX,
  placeLabelOffsets,
} from "./mark-size";
import type { MapPalette } from "./palette";
import {
  CLUSTER_LABEL,
  clusterImageExpression,
  clusterSortKey,
  dotsKindsFilter,
  kindColorExpression,
  kindsFilter,
  LISTED,
  litImageExpression,
  MINE,
  mineDrawKey,
  mineLabelKey,
  NOT_MINE,
  PLACE_LABEL,
  pinImageName,
  placeImageExpression,
  placeOpacityExpression,
  placeSortKey,
  slotColorExpression,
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

/** L17: from this zoom a pin draws wherever the pin fits; its name is optional. */
export const PINS_FIRST_ZOOM = 16;

const SELECTED: ExpressionSpecification = [
  "boolean",
  ["feature-state", "selected"],
  false,
];

export type PlacesLayerOptions = {
  palette: MapPalette;
  kinds: readonly FilterKind[];
  /**
   * H-1: the tiles are already filtered by the chips (`kinds=` on the
   * request), so the layers draw everything they are sent. Without it the
   * chips filter here, by the same primary-category kind.
   */
  kindsOnServer?: boolean;
  wantToGo: ReadonlySet<string>;
  /**
   * Places drawn lit (Map-desktop `pin-hover`, `plan-select`): the one the
   * pointer is on, here or on its row, and the picks.
   */
  lit?: readonly string[];
  /**
   * R-489: the open plan's stops. While there is one, every other mark
   * fades so the route reads (Map-desktop `plan`).
   */
  route?: readonly string[] | null;
};

/** How far a mark off the open route fades (Map-desktop `plan`). */
export const OFF_ROUTE_OPACITY = 0.45;

/** How much bigger a lit mark draws (Map-desktop `row-hover`: "scaled up"). */
export const LIT_SCALE = 1.15;

export type PlacesLayers = {
  dots: CircleLayerSpecification;
  placeDots: CircleLayerSpecification;
  placesFull: SymbolLayerSpecification;
  places: SymbolLayerSpecification;
  clusterLabels: SymbolLayerSpecification;
  clusters: SymbolLayerSpecification;
  placeLabels: SymbolLayerSpecification;
  selectedRing: CircleLayerSpecification;
  mine: SymbolLayerSpecification;
  lit: SymbolLayerSpecification;
  wantBadges: SymbolLayerSpecification;
};

/** The order `PlacesTileLayers` mounts the layers in, bottom to top. */
export const PLACES_LAYER_ORDER = [
  "dots",
  "placeDots",
  "placesFull",
  "places",
  "clusterLabels",
  "clusters",
  "placeLabels",
  "selectedRing",
  "mine",
  "lit",
  "wantBadges",
] as const satisfies readonly (keyof PlacesLayers)[];

const all = (
  ...tests: (ExpressionSpecification | null)[]
): FilterSpecification => {
  const kept = tests.filter((t): t is ExpressionSpecification => t !== null);
  if (kept.length === 0) return ["boolean", true] as FilterSpecification;
  return kept.length === 1 ? kept[0] : ["all", ...kept];
};

/** Your place's disc is put back on its point; a K3 pin is centred. */
const ICON_OFFSET: ExpressionSpecification = [
  "case",
  LISTED,
  mineIconOffsetExpression(),
  ["literal", [0, 0]],
];

export function placesLayers({
  palette,
  kinds,
  kindsOnServer = false,
  wantToGo,
  lit = [],
  route = null,
}: PlacesLayerOptions): PlacesLayers {
  // A layer's opacity, and a mark's that is no one place (dots, clusters).
  const placeOpacity: ExpressionSpecification =
    route === null
      ? placeOpacityExpression()
      : [
          "case",
          ["in", ["get", "id"], ["literal", [...route]]],
          placeOpacityExpression(),
          ["*", OFF_ROUTE_OPACITY, placeOpacityExpression()],
        ];
  const areaOpacity = route === null ? 1 : OFF_ROUTE_OPACITY;
  const chips = kindsOnServer ? [] : kinds;
  const kind = kindsFilter(chips);
  const source = PLACES_TILE_SOURCE_ID;
  const labelPaint = {
    "text-color": palette.label,
    "text-halo-color": palette.halo,
    "text-halo-width": 1.5,
  };
  const others = all(NOT_MINE, kind);
  const mine = all(MINE, kind);
  const pinLayout = {
    "icon-image": placeImageExpression(),
    "icon-allow-overlap": false,
    "icon-ignore-placement": false,
    "icon-padding": [MARK_PADDING_PX],
    "symbol-sort-key": placeSortKey(),
    "text-field": PLACE_LABEL,
    "text-font": LABEL_FONT,
    "text-size": LABEL_TEXT_PX,
    "text-padding": LABEL_PADDING_PX,
    "text-variable-anchor-offset": placeLabelOffsets(),
    "text-justify": "auto",
    "text-max-width": 8,
    "text-allow-overlap": false,
    "text-ignore-placement": false,
  } satisfies SymbolLayerSpecification["layout"];
  const pinPaint = {
    ...labelPaint,
    "icon-opacity": placeOpacity,
    "text-opacity": placeOpacity,
  };

  return {
    dots: {
      id: LAYER_IDS.DOTS,
      type: "circle",
      source,
      "source-layer": DOTS_LAYER,
      filter: all(dotsKindsFilter(chips)),
      paint: {
        "circle-radius": DOT_RADIUS_PX,
        "circle-color": slotColorExpression(palette.kind),
        "circle-stroke-width": DOT_RIM_PX,
        "circle-stroke-color": palette.rim,
        "circle-opacity": areaOpacity,
        "circle-stroke-opacity": areaOpacity,
      },
    },
    placeDots: {
      id: LAYER_IDS.PLACE_DOTS,
      type: "circle",
      source,
      "source-layer": PLACES_TILE_LAYERS.places,
      filter: others,
      paint: {
        "circle-radius": DOT_RADIUS_PX,
        "circle-color": kindColorExpression(palette.kind),
        "circle-stroke-width": DOT_RIM_PX,
        "circle-stroke-color": palette.rim,
        "circle-opacity": placeOpacity,
        "circle-stroke-opacity": placeOpacity,
      },
    },
    placesFull: {
      id: LAYER_IDS.PLACES_FULL,
      type: "symbol",
      source,
      "source-layer": PLACES_TILE_LAYERS.places,
      minzoom: PINS_FIRST_ZOOM,
      filter: others,
      layout: { ...pinLayout, "text-optional": true, "icon-optional": false },
      paint: pinPaint,
    },
    places: {
      id: LAYER_IDS.PLACES,
      type: "symbol",
      source,
      "source-layer": PLACES_TILE_LAYERS.places,
      maxzoom: PINS_FIRST_ZOOM,
      filter: others,
      layout: { ...pinLayout, "text-optional": false, "icon-optional": false },
      paint: pinPaint,
    },
    clusterLabels: {
      id: LAYER_IDS.CLUSTER_LABELS,
      type: "symbol",
      source,
      "source-layer": PLACES_TILE_LAYERS.clusters,
      layout: {
        "symbol-sort-key": clusterSortKey(),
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
      paint: { ...labelPaint, "text-opacity": areaOpacity },
    },
    clusters: {
      id: LAYER_IDS.CLUSTERS,
      type: "symbol",
      source,
      "source-layer": PLACES_TILE_LAYERS.clusters,
      layout: {
        // The count is in the sprite (F-144: touching bubbles never mix digits).
        "icon-image": clusterImageExpression(),
        "icon-allow-overlap": true,
        // In the collision index, so no name lands on a bubble (F-179).
        "icon-ignore-placement": false,
        "icon-padding": [MARK_PADDING_PX],
        "symbol-sort-key": clusterSortKey(),
      },
      paint: { "icon-opacity": areaOpacity },
    },
    placeLabels: {
      id: LAYER_IDS.PLACE_LABELS,
      type: "symbol",
      source,
      "source-layer": PLACES_TILE_LAYERS.places,
      filter: mine,
      layout: {
        "symbol-sort-key": mineLabelKey(),
        "text-field": PLACE_LABEL,
        "text-font": LABEL_FONT,
        "text-size": LABEL_TEXT_PX,
        "text-padding": LABEL_PADDING_PX,
        "text-variable-anchor-offset": [
          "case",
          LISTED,
          mineLabelOffsetExpression(),
          placeLabelOffsets(),
        ],
        "text-justify": "auto",
        "text-max-width": 8,
        "text-allow-overlap": false,
        "text-ignore-placement": false,
      },
      paint: { ...labelPaint, "text-opacity": placeOpacity },
    },
    selectedRing: {
      id: LAYER_IDS.SELECTED_RING,
      type: "circle",
      source,
      "source-layer": PLACES_TILE_LAYERS.places,
      filter: all(kind),
      paint: {
        // Map board "Selected": a 2.5 px ink ring outside the mark's edge.
        "circle-radius": [
          "case",
          LISTED,
          MARK_HIT_PX / 2 + 1.25,
          PIN_DISC_PX / 2 + PIN_RIM_PX + 1.25,
        ],
        "circle-color": palette.selected,
        "circle-opacity": 0,
        "circle-stroke-width": 2.5,
        "circle-stroke-color": palette.selected,
        "circle-stroke-opacity": ["case", SELECTED, 1, 0],
      },
    },
    mine: {
      id: LAYER_IDS.MINE,
      type: "symbol",
      source,
      "source-layer": PLACES_TILE_LAYERS.places,
      filter: mine,
      layout: {
        "icon-image": placeImageExpression(),
        "icon-offset": ICON_OFFSET,
        "icon-allow-overlap": true,
        // In the collision index, so every other name gives way (F-16).
        "icon-ignore-placement": false,
        "icon-padding": [MARK_PADDING_PX],
        "symbol-sort-key": mineDrawKey(),
      },
      paint: { "icon-opacity": placeOpacity },
    },
    lit: {
      id: LAYER_IDS.PLACES_LIT,
      type: "symbol",
      source,
      "source-layer": PLACES_TILE_LAYERS.places,
      filter: [
        "all",
        kind ?? ["boolean", true],
        ["in", ["get", "id"], ["literal", [...lit]]],
      ] as FilterSpecification,
      layout: {
        "icon-image": litImageExpression(),
        "icon-offset": ICON_OFFSET,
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
      filter: all(kind, wantToGoFilter(wantToGo)),
      layout: {
        "icon-image": pinImageName({ kind: "want" }),
        // Top left of your place (its chip is top right), top right of a pin.
        "icon-offset": [
          "case",
          LISTED,
          ["literal", [-15, -15]],
          ["literal", [13, -13]],
        ],
        "icon-allow-overlap": true,
        "icon-ignore-placement": true,
      },
      paint: { "icon-opacity": placeOpacity },
    },
  };
}

type ScreenPoint = { readonly x: number; readonly y: number };

/** A rendered feature as a tap reads it: its layer, and a point or points. */
export type TapFeature = {
  readonly layer: { readonly id: string };
  readonly geometry: GeoJSON.Geometry;
};

/**
 * C2-9: what a tap that hit no mark lands on, nearest first within `radius`
 * px: a named place's feature (it carries the place's `id`), or one of the
 * `dots` layer's unnamed places, which a tile sends as a MultiPoint per kind
 * with no ids, so only its point is known (the caller looks the place up).
 */
export type TapTarget<F extends TapFeature> =
  | { readonly kind: "feature"; readonly feature: F }
  | { readonly kind: "dot"; readonly lng: number; readonly lat: number };

export function nearestTapTarget<F extends TapFeature>(
  features: readonly F[],
  at: ScreenPoint,
  project: (lngLat: readonly [number, number]) => ScreenPoint,
  radius: number,
  dotsLayerId: string,
): TapTarget<F> | null {
  const candidates: { target: TapTarget<F>; lngLat: [number, number] }[] = [];
  for (const feature of features) {
    const g = feature.geometry;
    if (feature.layer.id === dotsLayerId && g.type === "MultiPoint") {
      for (const [lng, lat] of g.coordinates) {
        if (lng === undefined || lat === undefined) continue;
        candidates.push({
          target: { kind: "dot", lng, lat },
          lngLat: [lng, lat],
        });
      }
    } else if (feature.layer.id !== dotsLayerId && g.type === "Point") {
      const [lng, lat] = g.coordinates;
      if (lng === undefined || lat === undefined) continue;
      candidates.push({
        target: { kind: "feature", feature },
        lngLat: [lng, lat],
      });
    }
  }
  return (
    nearestWithin(candidates, at, (c) => project(c.lngLat), radius)?.target ??
    null
  );
}

/**
 * W2-D9: what a tap opens. A mark it hit opens; so does a place's name, but
 * a name is wide and sits beside its pin, so it never takes a tap from a
 * mark nearer the finger: on a name, the nearest mark within the tap radius
 * wins (`nearest`, from `nearestTapTarget`), and the name opens its place
 * only when no mark is that near. With nothing hit, the nearest mark opens.
 * `nearest` is read only when it is asked for, as it queries the map.
 */
export function resolveTap<F extends TapFeature>(
  hit: F | undefined,
  nearest: () => TapTarget<F> | null,
  labelsLayerId: string,
): TapTarget<F> | null {
  if (hit === undefined) return nearest();
  if (hit.layer.id !== labelsLayerId) return { kind: "feature", feature: hit };
  return nearest() ?? { kind: "feature", feature: hit };
}

/**
 * C2-9: the place a tapped dot stands for, among `places` (In view's, or a
 * small `mapInView` box's): the one drawn within `radius` px of the dot.
 * Tile points are quantised, so equal coordinates cannot be asked for.
 */
export function placeAtDot<
  P extends { location: { coordinates: readonly number[] } },
>(
  places: readonly P[],
  dot: ScreenPoint,
  project: (lngLat: readonly [number, number]) => ScreenPoint,
  radius = DOT_MATCH_PX,
): P | null {
  return nearestWithin(
    places,
    dot,
    (place) => {
      const [lng, lat] = place.location.coordinates;
      return lng === undefined || lat === undefined
        ? null
        : project([lng, lat]);
    },
    radius,
  );
}

/** How far a listed place may sit from the dot drawn for it, in px. */
export const DOT_MATCH_PX = 3;

/**
 * F-26: a dot is not a button, so a tap that finds no mark opens the
 * nearest named place within `radius` px of it, or nothing. `pointOf` gives
 * an item's screen point (null when it has none).
 */
export function nearestWithin<T>(
  items: readonly T[],
  at: ScreenPoint,
  pointOf: (item: T) => ScreenPoint | null,
  radius: number,
): T | null {
  let best: T | null = null;
  let bestD = radius * radius;
  for (const item of items) {
    const p = pointOf(item);
    if (p === null) continue;
    const d = (p.x - at.x) ** 2 + (p.y - at.y) ** 2;
    if (d <= bestD) {
      best = item;
      bestD = d;
    }
  }
  return best;
}
