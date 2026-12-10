"use client";

import type * as GeoJSON from "geojson";
import { useMemo } from "react";
import type {
  CircleLayerSpecification,
  LineLayerSpecification,
  SymbolLayerSpecification,
} from "react-map-gl/maplibre";
import { Layer, Source } from "react-map-gl/maplibre";
import type { PlaceResult } from "../types";
import { LAYER_IDS, SOURCE_IDS } from "./constants";
import type { MapPalette } from "./palette";
import { LABEL_FONT } from "./places-layers";

/** Where a stop's number sits from its pin's centre, CSS px (up and left). */
const BADGE_OFFSET: [number, number] = [-16, -18];

/**
 * A plan's stops as GeoJSON: the route as one straight dashed line in pick
 * order, and each stop's number. Straight lines only: no route API (L28).
 */
export function planFeatures(
  stops: readonly PlaceResult[],
): GeoJSON.FeatureCollection {
  const points = stops.map((stop) => stop.location.coordinates);
  const features: GeoJSON.Feature[] = stops.map((stop, i) => ({
    type: "Feature",
    geometry: { type: "Point", coordinates: [...stop.location.coordinates] },
    properties: { n: String(i + 1), id: stop.id },
  }));
  if (points.length > 1) {
    features.unshift({
      type: "Feature",
      geometry: {
        type: "LineString",
        coordinates: points.map((point) => [...point]),
      },
      properties: {},
    });
  }
  return { type: "FeatureCollection", features };
}

function planLayers(palette: MapPalette): {
  line: LineLayerSpecification;
  stops: CircleLayerSpecification;
  numbers: SymbolLayerSpecification;
} {
  const source = SOURCE_IDS.PLAN;
  return {
    line: {
      id: LAYER_IDS.PLAN_LINE,
      type: "line",
      source,
      filter: ["==", ["geometry-type"], "LineString"],
      layout: { "line-cap": "round", "line-join": "round" },
      paint: {
        "line-color": palette.selected,
        "line-width": 2,
        "line-dasharray": [2, 2],
      },
    },
    stops: {
      id: LAYER_IDS.PLAN_STOPS,
      type: "circle",
      source,
      filter: ["==", ["geometry-type"], "Point"],
      paint: {
        "circle-radius": 9,
        "circle-color": palette.selected,
        "circle-stroke-color": palette.halo,
        "circle-stroke-width": 1.5,
        "circle-translate": BADGE_OFFSET,
      },
    },
    numbers: {
      id: LAYER_IDS.PLAN_STOP_NUMBERS,
      type: "symbol",
      source,
      filter: ["==", ["geometry-type"], "Point"],
      layout: {
        "text-field": ["get", "n"],
        "text-font": LABEL_FONT,
        "text-size": 11,
        "text-allow-overlap": true,
        "text-ignore-placement": true,
      },
      paint: {
        "text-color": palette.halo,
        "text-translate": BADGE_OFFSET,
      },
    },
  };
}

/**
 * Map-desktop `plan` (DSB-25): the plan on the map, a dashed line through
 * the stops and a numbered badge on each, over the places' own pins.
 */
export function PlanRouteLayer({
  stops,
  palette,
}: {
  stops: readonly PlaceResult[];
  palette: MapPalette;
}) {
  const data = useMemo(() => planFeatures(stops), [stops]);
  const layers = useMemo(() => planLayers(palette), [palette]);
  return (
    <Source id={SOURCE_IDS.PLAN} type="geojson" data={data}>
      <Layer {...layers.line} />
      <Layer {...layers.stops} />
      <Layer {...layers.numbers} />
    </Source>
  );
}
