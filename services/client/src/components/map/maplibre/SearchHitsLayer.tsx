"use client";

import type * as GeoJSON from "geojson";
import { useMemo } from "react";
import type { SymbolLayerSpecification } from "react-map-gl/maplibre";
import { Layer, Source } from "react-map-gl/maplibre";
import type { PlaceRank } from "../core/place-ranks";
import type { PlaceResult } from "../types";
import { LAYER_IDS, SOURCE_IDS } from "./constants";
import type { MapPalette } from "./palette";
import { pinGlyphOf, pinImageName } from "./pin-art";
import { LABEL_FONT } from "./places-layers";

const EMPTY: GeoJSON.FeatureCollection = {
  type: "FeatureCollection",
  features: [],
};

/**
 * Map board `search-map` (H5-90 / F-148): a search's hits as named pins.
 * Each is the mark the tiles would draw for it (a rank tag when it is on one
 * of the viewer's lists, else the kind disc) with its name beside it, so the
 * hits read on the map wherever they are, in view of the tiles or not. The
 * selected hit is left to `SelectedPlaceLayer`, which rings it.
 */
export function searchHitFeatures(
  hits: readonly PlaceResult[],
  ranks: ReadonlyMap<string, PlaceRank>,
  selectedId: string | null,
): GeoJSON.FeatureCollection {
  const features = hits.flatMap((hit): GeoJSON.Feature[] => {
    if (hit.id === selectedId) return [];
    const glyph = pinGlyphOf(hit.primary_category);
    const rank = ranks.get(hit.id);
    const band = rank?.band ?? null;
    return [
      {
        type: "Feature",
        geometry: { type: "Point", coordinates: hit.location.coordinates },
        properties: {
          id: hit.id,
          name: hit.name,
          image: pinImageName(
            band === null
              ? { kind: "place", glyph }
              : { kind: "rank", band, glyph, rank: rank?.rank ?? null },
          ),
        },
      },
    ];
  });
  return features.length === 0
    ? EMPTY
    : { type: "FeatureCollection", features };
}

export function SearchHitsLayer({
  hits,
  ranks,
  selectedId,
  palette,
}: {
  /** The search's hits; empty when no search is on the map. */
  hits: readonly PlaceResult[];
  ranks: ReadonlyMap<string, PlaceRank>;
  selectedId: string | null;
  palette: MapPalette;
}) {
  const data = useMemo(
    () => searchHitFeatures(hits, ranks, selectedId),
    [hits, ranks, selectedId],
  );
  const pin: SymbolLayerSpecification = useMemo(
    () => ({
      id: LAYER_IDS.SEARCH_HITS,
      type: "symbol",
      source: SOURCE_IDS.SEARCH_HITS,
      layout: {
        "icon-image": ["get", "image"],
        "icon-allow-overlap": true,
        "text-field": ["get", "name"],
        "text-font": LABEL_FONT,
        "text-size": 12,
        "text-variable-anchor": ["right", "left"],
        "text-radial-offset": 1.9,
        "text-justify": "auto",
        "text-max-width": 8,
        // A name that would cover another mark is left out; the mark stays.
        "text-optional": true,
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
    <Source id={SOURCE_IDS.SEARCH_HITS} type="geojson" data={data}>
      <Layer {...pin} />
    </Source>
  );
}
