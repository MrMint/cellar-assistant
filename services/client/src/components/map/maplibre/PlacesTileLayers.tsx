"use client";

import type { Map as MaplibreMap } from "maplibre-gl";
import { useCallback, useEffect, useMemo, useRef } from "react";
import { Layer, Source, useMap } from "react-map-gl/maplibre";
import type { FilterKind } from "../core/map-places";
import type { MapBounds } from "../types";
import type { MapPalette } from "./palette";
import { type PinImage, parsePinImage, stylePinImages } from "./pin-art";
import { drawPin, PIN_PIXEL_RATIO } from "./pin-draw";
import { PLACES_LAYER_ORDER, placesLayers } from "./places-layers";
import { type TileView, tileFeatureOf, tileViewIn } from "./tile-view";
import {
  PLACES_TILE_LAYERS,
  PLACES_TILE_SOURCE_ID,
  placesTileSource,
  type TileFilters,
} from "./tiles";

/**
 * Through the app's own image optimiser: same origin, so a canvas can draw
 * it, and a 200 px rendition rather than the original.
 */
const optimised = (url: string): string =>
  `/_next/image?url=${encodeURIComponent(url)}&w=200&q=75`;

const NONE_LIT: readonly string[] = [];

/** The photo pin inside `image`, plain or lit; null for any other mark. */
const photoPinOf = (
  image: PinImage,
): Extract<PinImage, { kind: "photo" }> | null =>
  image.kind === "photo"
    ? image
    : image.kind === "lit" && image.mark.kind === "photo"
      ? image.mark
      : null;

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const image = new Image();
    image.onload = () => resolve(image);
    image.onerror = reject;
    image.src = src;
  });
}

/**
 * The map's places from the places vector tiles (J-35, H-38): pins, photo
 * pins and clusters as MapLibre draws them per viewer, the selected ring,
 * and want-to-try badges. Reports what it draws in view (`onView`) so "In
 * view" counts the same places (FR-6).
 */
export function PlacesTileLayers({
  filters,
  kinds,
  wantToGo,
  palette,
  selectedId,
  lit = NONE_LIT,
  bounds,
  photoUrls,
  onView,
}: {
  /** Places drawn lit: the hovered one and the picks (Map-desktop). */
  lit?: readonly string[];
  filters: TileFilters;
  kinds: readonly FilterKind[];
  wantToGo: ReadonlySet<string>;
  palette: MapPalette;
  selectedId: string | null;
  bounds: MapBounds | null;
  /** Place id → its photo's URL, from the list's copy of each place. */
  photoUrls: ReadonlyMap<string, string>;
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
    () => placesLayers({ palette, kinds, wantToGo, lit }),
    [palette, kinds, wantToGo, lit],
  );

  // The sprites: drawn when MapLibre asks for a name it lacks, redrawn in
  // place when the palette changes. A photo pin draws its glyph first and
  // its photo once that has loaded (PLC-26); its URL is the list's copy of
  // the place's (`photo_url`), so a place the list has not fetched keeps its
  // glyph until it has.
  const paletteRef = useRef(palette);
  paletteRef.current = palette;
  const photoUrlsRef = useRef(photoUrls);
  photoUrlsRef.current = photoUrls;
  const photos = useRef(new Map<string, Promise<HTMLImageElement | null>>());
  const loaded = useRef(new Map<string, HTMLImageElement>());
  const drawPhoto = useCallback(
    (map: MaplibreMap, id: string, image: PinImage) => {
      const pin = photoPinOf(image);
      if (pin === null || loaded.current.has(pin.placeId)) return;
      const url = photoUrlsRef.current.get(pin.placeId);
      if (!url) return;
      let pending = photos.current.get(url);
      if (!pending) {
        pending = loadImage(optimised(url)).catch(() => null);
        photos.current.set(url, pending);
      }
      void pending.then((img) => {
        if (!img || !map.hasImage(id)) return;
        loaded.current.set(pin.placeId, img);
        map.updateImage(id, drawPin(image, paletteRef.current, img));
      });
    },
    [],
  );
  // F-175: MapLibre 6 lays out a sprite only if it is there when the
  // missing-image resolver returns; a `styleimagemissing` listener's
  // `addImage` comes too late for that request, and it warns "could not be
  // loaded" for every pin.
  useEffect(() => {
    if (!map) return;
    map.setMissingStyleImageResolver((id) => {
      const image = parsePinImage(id);
      if (!image || map.hasImage(id)) return;
      const pin = photoPinOf(image);
      const photo = pin ? (loaded.current.get(pin.placeId) ?? null) : null;
      map.addImage(id, drawPin(image, paletteRef.current, photo), {
        pixelRatio: PIN_PIXEL_RATIO,
      });
      drawPhoto(map, id, image);
    });
    return () => {
      map.setMissingStyleImageResolver(null);
    };
  }, [map, drawPhoto]);

  // A photo URL that arrives after its pin was drawn.
  // biome-ignore lint/correctness/useExhaustiveDependencies: re-run when the list's photo URLs change (read through a ref).
  useEffect(() => {
    if (!map) return;
    for (const { id, image } of stylePinImages(map)) {
      if (photoPinOf(image)) drawPhoto(map, id, image);
    }
  }, [map, photoUrls, drawPhoto]);

  // A theme change redraws every sprite of ours the style still holds.
  useEffect(() => {
    if (!map) return;
    for (const { id, image } of stylePinImages(map)) {
      const pin = photoPinOf(image);
      const photo = pin ? (loaded.current.get(pin.placeId) ?? null) : null;
      map.updateImage(id, drawPin(image, palette, photo));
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

  // A new filter set is a new source: the view waits for its tiles.
  // biome-ignore lint/correctness/useExhaustiveDependencies: a new source (new filters) clears the view until its tiles report.
  useEffect(() => {
    onView(null);
  }, [sourceKey, onView]);

  return (
    <Source key={sourceKey} id={PLACES_TILE_SOURCE_ID} {...source}>
      {/* F-179: bottom to top, the names under every mark. */}
      {PLACES_LAYER_ORDER.map((key) => (
        <Layer key={key} {...layers[key]} />
      ))}
    </Source>
  );
}
