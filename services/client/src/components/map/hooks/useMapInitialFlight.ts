"use client";

import { type RefObject, useEffect, useRef } from "react";
import type { MapRef } from "react-map-gl/maplibre";
import { locateCamera } from "../maplibre/locate-view";

const FALLBACK_CENTER = { longitude: -89.5, latitude: 44.5 };

interface UseMapInitialFlightOptions {
  mapRef: RefObject<MapRef | null>;
  mapReady: boolean;
  userLocation: { latitude: number; longitude: number } | null;
  locationLoading: boolean;
  cachedLocation?: { latitude: number; longitude: number } | null;
  /** F-191: a list's link opens on the list; the location must not pull it away. */
  suppressFlight?: boolean;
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
}: UseMapInitialFlightOptions) {
  const hasFlownRef = useRef(false);

  // Fly to user location once both geolocation and map are ready.
  // Without mapReady, the effect fires on the same render the Map mounts
  // but before onLoad — flyTo silently fails on an unloaded map.
  useEffect(() => {
    if (suppressFlight) return;
    if (userLocation && !hasFlownRef.current && mapRef.current && mapReady) {
      hasFlownRef.current = true;
      // FR-19: the first fix frames the neighbourhood, as the button does.
      mapRef.current.flyTo(locateCamera(userLocation));
    }
  }, [userLocation, mapReady, mapRef, suppressFlight]);

  // Capture initial view state once geolocation resolves.
  // A ref (not useMemo) is used because useMemo([], []) would compute
  // on the very first render when userLocation is still null, before the
  // loading guard returns early. The ref defers the capture until
  // locationLoading is false, which is when the Map actually mounts.
  const initialViewStateRef = useRef<{
    longitude: number;
    latitude: number;
    zoom: number;
  } | null>(null);

  if (!initialViewStateRef.current && (!locationLoading || cachedLocation)) {
    const center = userLocation ?? cachedLocation ?? FALLBACK_CENTER;
    initialViewStateRef.current = {
      longitude: center.longitude,
      latitude: center.latitude,
      zoom: userLocation ? 15 : cachedLocation ? 14 : 8,
    };
  }

  // Sticky (D14): once the map has drawn, a location request started later —
  // the pre-prompt's Continue, or the location button — must not put the
  // "Getting your location..." screen back over it and unmount the map.
  const readyRef = useRef(false);
  readyRef.current ||=
    !locationLoading || userLocation !== null || cachedLocation != null;

  return {
    initialViewState: initialViewStateRef.current ?? {
      longitude: FALLBACK_CENTER.longitude,
      latitude: FALLBACK_CENTER.latitude,
      zoom: 8,
    },
    /** True once geolocation has resolved, cached location exists, or location arrived. Controls the loading screen. */
    isLocationReady: readyRef.current,
  };
}
