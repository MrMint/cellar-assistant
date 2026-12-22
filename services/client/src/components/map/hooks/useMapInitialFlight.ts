"use client";

import { useSearchParams } from "next/navigation";
import { type RefObject, useEffect, useRef } from "react";
import type { MapRef } from "react-map-gl/maplibre";
import { locateCamera } from "../maplibre/locate-view";
import { type MapCamera, readCamera } from "../state/map-camera";
import { cameraFromUrl, type UrlCamera } from "./map-url";

const FALLBACK_CENTER = { longitude: -89.5, latitude: 44.5 };

interface UseMapInitialFlightOptions {
  mapRef: RefObject<MapRef | null>;
  mapReady: boolean;
  userLocation: { latitude: number; longitude: number } | null;
  locationLoading: boolean;
  cachedLocation?: { latitude: number; longitude: number } | null;
  /** F-191: a list's link opens on the list; the location must not pull it away. */
  suppressFlight?: boolean;
  /**
   * R-31: the person tapped Go to my location and waits for it. The flight is
   * then theirs, wherever the map opened. `onAskedFlight` ends the wait.
   */
  asked?: boolean;
  onAskedFlight?: () => void;
  /**
   * F-19: the map whose kept camera this mount opens on (`state/map-camera`),
   * or null to open as new (a place's link, which frames its place).
   */
  cameraKey?: string | null;
  /** MAP-6: the zoom the flight to you ends at. */
  zoomFor?: (at: { latitude: number; longitude: number }) => number;
}

type ViewState = {
  longitude: number;
  latitude: number;
  zoom: number;
} & Partial<Pick<MapCamera, "bearing" | "pitch">>;

/**
 * The view the map mounts on: a camera the URL names (`?lat=&lng=&z=`,
 * F-32), else the camera this tab left it at (F-19), else you, else the
 * cached location, else the fallback.
 */
export function initialViewFor({
  fromUrl = null,
  restored,
  userLocation,
  cachedLocation,
}: {
  fromUrl?: UrlCamera | null;
  restored: MapCamera | null;
  userLocation: { latitude: number; longitude: number } | null;
  cachedLocation?: { latitude: number; longitude: number } | null;
}): ViewState {
  if (fromUrl) return { ...fromUrl };
  if (restored) return { ...restored };
  const center = userLocation ?? cachedLocation ?? FALLBACK_CENTER;
  return {
    longitude: center.longitude,
    latitude: center.latitude,
    zoom: userLocation ? 15 : cachedLocation ? 14 : 8,
  };
}

/**
 * Manages the initial fly-to-user-location animation and computes
 * the initial view state for the MapGL component.
 *
 * - Flies to the user's location once both geolocation and map are ready
 * - Computes initial view state (deferred until locationLoading resolves)
 * - Reports whether the location guard has cleared (for loading screen)
 */
export function useMapInitialFlight({
  mapRef,
  mapReady,
  userLocation,
  locationLoading,
  cachedLocation,
  suppressFlight = false,
  asked = false,
  onAskedFlight,
  cameraKey = null,
  zoomFor,
}: UseMapInitialFlightOptions) {
  // F-32: a camera in the URL wins over the kept one; both are read once,
  // on the mount, and later writes are this map's own (F-19).
  const searchParams = useSearchParams();
  const restoredRef = useRef<{
    camera: MapCamera | null;
    fromUrl: UrlCamera | null;
  } | null>(null);
  restoredRef.current ??= {
    camera: cameraKey === null ? null : readCamera(cameraKey),
    fromUrl: searchParams ? cameraFromUrl(searchParams) : null,
  };
  const fromUrl = restoredRef.current.fromUrl;
  // Opened where the URL or the kept camera says: like a kept camera, the
  // location does not pull it away.
  const restored: MapCamera | null = fromUrl
    ? { ...fromUrl, bearing: 0, pitch: 0 }
    : restoredRef.current.camera;
  const hasFlownRef = useRef(restored !== null);
  const zoomForRef = useRef(zoomFor);
  zoomForRef.current = zoomFor;

  // Fly to user location once both geolocation and map are ready.
  // Without mapReady, the effect fires on the same render the Map mounts
  // but before onLoad — flyTo silently fails on an unloaded map.
  useEffect(() => {
    if (!asked && (suppressFlight || hasFlownRef.current)) return;
    if (userLocation && mapRef.current && mapReady) {
      hasFlownRef.current = true;
      if (asked) onAskedFlight?.();
      // FR-19: the first fix frames the neighbourhood, as the button does.
      mapRef.current.flyTo(
        locateCamera(userLocation, zoomForRef.current?.(userLocation)),
      );
    }
  }, [userLocation, mapReady, mapRef, suppressFlight, asked, onAskedFlight]);

  // Capture initial view state once geolocation resolves.
  // A ref (not useMemo) is used because useMemo([], []) would compute
  // on the very first render when userLocation is still null, before the
  // loading guard returns early. The ref defers the capture until
  // locationLoading is false, which is when the Map actually mounts.
  const initialViewStateRef = useRef<ViewState | null>(null);

  if (
    !initialViewStateRef.current &&
    (restored || !locationLoading || cachedLocation)
  ) {
    initialViewStateRef.current = initialViewFor({
      fromUrl,
      restored,
      userLocation,
      cachedLocation,
    });
  }

  // Sticky (D14): once the map has drawn, a location request started later —
  // the pre-prompt's Continue, or the location button — must not put the
  // "Getting your location..." screen back over it and unmount the map.
  const readyRef = useRef(false);
  readyRef.current ||=
    restored !== null ||
    !locationLoading ||
    userLocation !== null ||
    cachedLocation != null;

  return {
    initialViewState: initialViewStateRef.current ?? {
      longitude: FALLBACK_CENTER.longitude,
      latitude: FALLBACK_CENTER.latitude,
      zoom: 8,
    },
    /** True once geolocation has resolved, cached location exists, or location arrived. Controls the loading screen. */
    isLocationReady: readyRef.current,
    /** F-19: the map opened on the camera this tab left it at, or the URL's (F-32). */
    restored: restored !== null,
  };
}
