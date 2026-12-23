"use client";

import type { Map as MaplibreMap } from "maplibre-gl";
import { useEffect, useMemo, useRef } from "react";
import { Layer, Source, useMap } from "react-map-gl/maplibre";
import type { FilterKind } from "../core/map-places";
import type { MapBounds } from "../types";
import type { MapPalette } from "./palette";
import { parsePinImage, stylePinImages } from "./pin-art";
import { drawPin, PIN_PIXEL_RATIO } from "./pin-draw";
import { PLACES_LAYER_ORDER, placesLayers } from "./places-layers";
import { type TileView, tileFeatureOf, tileViewIn } from "./tile-view";
import {
  PLACES_TILE_LAYERS,
  PLACES_TILE_SOURCE_ID,
  placesTileSource,
  placesTileViewOf,
  resetPlacesTileTimeouts,
  setPlacesTileView,
  type TileFilters,
} from "./tiles";

const NONE_LIT: readonly string[] = [];

/**
 * The map's places from the places vector tiles (J-35, L17–L19): dots, kind
 * pins, your places and clusters as MapLibre draws them per viewer, the
 * selected ring, and want-to-try badges. Reports what it draws in view (`onView`) so "In
 * view" counts the same places (FR-6).
 */
export function PlacesTileLayers({
  filters,
  kinds,
  wantToGo,
  palette,
  selectedId,
  lit = NONE_LIT,
  route = null,
  bounds,
  hidden = false,
  onView,
}: {
  /** Places drawn lit: the hovered one and the picks (Map-desktop). */
  lit?: readonly string[];
  /** The open plan's stops: every other mark fades (R-489). */
  route?: readonly string[] | null;
  filters: TileFilters;
  kinds: readonly FilterKind[];
  wantToGo: ReadonlySet<string>;
  palette: MapPalette;
  selectedId: string | null;
  bounds: MapBounds | null;
  /** MAP-2: a search's hits are on the map, and only they. */
  hidden?: boolean;
  onView: (view: TileView | null) => void;
}) {
  const { current } = useMap();
  const map: MaplibreMap | undefined = current?.getMap();

  const origin = typeof window === "undefined" ? "" : window.location.origin;
  const source = useMemo(
    () => placesTileSource(origin, filters),
    [origin, filters],
  );
  const sourceKey = source.tiles?.[0] ?? "";

  const layers = useMemo(
    () =>
      placesLayers({
        palette,
        kinds,
        // H-1: chips on the request filter the tiles themselves.
        kindsOnServer: (filters.kinds?.length ?? 0) > 0,
        wantToGo,
        lit,
        route,
      }),
    [palette, kinds, filters.kinds, wantToGo, lit, route],
  );

  // The sprites: drawn when MapLibre asks for a name it lacks, redrawn in
  // place when the palette changes.
  const paletteRef = useRef(palette);
  paletteRef.current = palette;
  // F-175: MapLibre 6 lays out a sprite only if it is there when the
  // missing-image resolver returns; a `styleimagemissing` listener's
  // `addImage` comes too late for that request, and it warns "could not be
  // loaded" for every pin.
  useEffect(() => {
    if (!map) return;
    map.setMissingStyleImageResolver((id) => {
      const image = parsePinImage(id);
      if (!image || map.hasImage(id)) return;
      map.addImage(id, drawPin(image, paletteRef.current), {
        pixelRatio: PIN_PIXEL_RATIO,
      });
    });
    return () => {
      map.setMissingStyleImageResolver(null);
    };
  }, [map]);

  // A theme change redraws every sprite of ours the style still holds.
  useEffect(() => {
    if (!map) return;
    for (const { id, image } of stylePinImages(map)) {
      map.updateImage(id, drawPin(image, palette));
    }
  }, [map, palette]);

  // The selected place's ring (one ring in ink, W-19).
  const selectedRef = useRef<string | null>(null);
  // biome-ignore lint/correctness/useExhaustiveDependencies: a new source (new filters) loses feature state; re-apply on it.
  useEffect(() => {
    if (!map) return;
    const target = {
      source: PLACES_TILE_SOURCE_ID,
      sourceLayer: PLACES_TILE_LAYERS.places,
    };
    const apply = () => {
      if (!map.getSource(PLACES_TILE_SOURCE_ID)) return;
      const previous = selectedRef.current;
      if (previous !== null && previous !== selectedId) {
        map.setFeatureState({ ...target, id: previous }, { selected: false });
      }
      if (selectedId !== null) {
        map.setFeatureState({ ...target, id: selectedId }, { selected: true });
      }
      selectedRef.current = selectedId;
    };
    apply();
    map.on("sourcedata", apply);
    return () => {
      map.off("sourcedata", apply);
    };
  }, [map, selectedId, sourceKey]);

  // What the tiles draw in view, each time the map settles (FR-6).
  const kindsRef = useRef(kinds);
  kindsRef.current = kinds;
  const boundsRef = useRef(bounds);
  boundsRef.current = bounds;
  // biome-ignore lint/correctness/useExhaustiveDependencies: re-count on a new source, new chips or a new view (read through refs).
  useEffect(() => {
    if (!map) return;
    const report = () => {
      const view = boundsRef.current;
      if (!view || !map.getSource(PLACES_TILE_SOURCE_ID)) return;
      if (!map.isSourceLoaded(PLACES_TILE_SOURCE_ID)) return;
      const features = [
        PLACES_TILE_LAYERS.places,
        PLACES_TILE_LAYERS.clusters,
      ].flatMap((sourceLayer) =>
        map
          .querySourceFeatures(PLACES_TILE_SOURCE_ID, { sourceLayer })
          .flatMap((feature) => {
            const tile = tileFeatureOf({
              sourceLayer,
              geometry: feature.geometry,
              properties: feature.properties,
            });
            return tile ? [tile] : [];
          }),
      );
      onView(tileViewIn(features, view, kindsRef.current));
    };
    report();
    map.on("idle", report);
    return () => {
      map.off("idle", report);
    };
  }, [map, onView, sourceKey, kinds, bounds]);

  // C2-3: which tiles are on screen, each time the map settles, so the
  // "zoom in" notice shows exactly while a timed-out one is in view. A map
  // that goes forgets every noted tile.
  const filtersRef = useRef(filters);
  filtersRef.current = filters;
  // biome-ignore lint/correctness/useExhaustiveDependencies: a new source (new filters, read through the ref) is a new tile query.
  useEffect(() => {
    if (!map) return;
    const track = () => {
      const b = map.getBounds();
      setPlacesTileView(
        placesTileViewOf(
          {
            west: b.getWest(),
            east: b.getEast(),
            north: b.getNorth(),
            south: b.getSouth(),
          },
          map.getZoom(),
          filtersRef.current,
        ),
      );
    };
    track();
    map.on("moveend", track);
    return () => {
      map.off("moveend", track);
    };
  }, [map, sourceKey]);
  useEffect(() => () => resetPlacesTileTimeouts(), []);

  // A new filter set is a new source: the view waits for its tiles.
  // biome-ignore lint/correctness/useExhaustiveDependencies: a new source (new filters) clears the view until its tiles report.
  useEffect(() => {
    onView(null);
  }, [sourceKey, onView]);

  return (
    <Source key={sourceKey} id={PLACES_TILE_SOURCE_ID} {...source}>
      {/* F-179: bottom to top, the names under every mark. */}
      {PLACES_LAYER_ORDER.map((key) => (
        <Layer
          key={key}
          {...layers[key]}
          layout={{
            ...layers[key].layout,
            visibility: hidden ? "none" : "visible",
          }}
        />
      ))}
    </Source>
  );
}
