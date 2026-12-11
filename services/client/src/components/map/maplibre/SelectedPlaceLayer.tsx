"use client";

import type * as GeoJSON from "geojson";
import { useMemo } from "react";
import type {
  CircleLayerSpecification,
  SymbolLayerSpecification,
} from "react-map-gl/maplibre";
import { Layer, Source } from "react-map-gl/maplibre";
import type { PlaceResult } from "../types";
import { LAYER_IDS, SOURCE_IDS } from "./constants";
import {
  iconOffsetOf,
  MARK_HIT_PX,
  mineExtentFor,
  PIN_DISC_PX,
  PIN_RIM_PX,
  placeLabelOffsets,
} from "./mark-size";
import type { MapPalette } from "./palette";
import { type Band, pinGlyphOf, pinImageName } from "./pin-art";
import { LABEL_FONT } from "./places-layers";

const EMPTY: GeoJSON.FeatureCollection = {
  type: "FeatureCollection",
  features: [],
};

/** A list place's band, 0 included (FR-2); null off the viewer's lists. */
const asBand = (band: number | null | undefined): Band | null =>
  band !== undefined && band !== null && band >= 0 && band <= 5
    ? (band as Band)
    : null;

/**
 * The selected place when the tiles do not draw it (a search hit outside
 * the view, a deep link before its tile): the same mark as the tiles would
 * draw, with the selected ring (one ring in ink, W-19), named.
 */
export function SelectedPlaceLayer({
  selectedPlace,
  palette,
}: {
  /** Null when nothing is selected or the tiles already draw it. */
  selectedPlace: PlaceResult | null;
  palette: MapPalette;
}) {
  const data = useMemo((): GeoJSON.FeatureCollection => {
    if (!selectedPlace) return EMPTY;
    const glyph = pinGlyphOf(selectedPlace.primary_category);
    const band = asBand(selectedPlace.my_band);
    return {
      type: "FeatureCollection",
      features: [
        {
          type: "Feature",
          geometry: {
            type: "Point",
            coordinates: selectedPlace.location.coordinates,
          },
          properties: {
            id: selectedPlace.id,
            name: selectedPlace.name,
            listed: band !== null,
            offset: band === null ? [0, 0] : iconOffsetOf(mineExtentFor(0)),
            image: pinImageName(
              band === null
                ? { kind: "place", glyph }
                : { kind: "rank", band, glyph, rank: null },
            ),
          },
        },
      ],
    };
  }, [selectedPlace]);

  const ring: CircleLayerSpecification = useMemo(
    () => ({
      id: `${LAYER_IDS.SELECTED_PIN}-ring`,
      type: "circle",
      source: SOURCE_IDS.SELECTED_PLACE,
      paint: {
        // Map board "Selected": a 2.5 px ink ring outside the mark's edge.
        "circle-radius": [
          "case",
          ["boolean", ["get", "listed"], false],
          MARK_HIT_PX / 2 + 1.25,
          PIN_DISC_PX / 2 + PIN_RIM_PX + 1.25,
        ],
        "circle-opacity": 0,
        "circle-stroke-width": 2.5,
        "circle-stroke-color": palette.selected,
      },
    }),
    [palette],
  );

  const pin: SymbolLayerSpecification = useMemo(
    () => ({
      id: LAYER_IDS.SELECTED_PIN,
      type: "symbol",
      source: SOURCE_IDS.SELECTED_PLACE,
      layout: {
        "icon-image": ["get", "image"],
        "icon-offset": ["get", "offset"],
        "icon-allow-overlap": true,
        "text-field": ["get", "name"],
        "text-font": LABEL_FONT,
        "text-size": 12,
        "text-variable-anchor-offset": placeLabelOffsets(),
        "text-justify": "auto",
        "text-max-width": 8,
        "text-optional": true,
        "text-allow-overlap": true,
      },
      paint: {
        "text-color": palette.label,
        "text-halo-color": palette.halo,
        "text-halo-width": 1.5,
      },
    }),
    [palette],
  );

  return (
    <Source id={SOURCE_IDS.SELECTED_PLACE} type="geojson" data={data}>
      <Layer {...ring} />
      <Layer {...pin} />
    </Source>
  );
}
