"use client";

import {
  type MutableRefObject,
  type RefObject,
  useEffect,
  useRef,
} from "react";
import type { MapRef } from "react-map-gl/maplibre";
import { usePlaceActions } from "../actions";
import { deepLinkZoom } from "../maplibre/pane-camera";
import type { PlaceDetailsDrawerRef } from "../places/PlaceDetailsDrawer";
import type { PlaceResult } from "../types";
import { DETAIL_PANEL_WIDTH, getDrawerOffset } from "../utils/layout";
import { useMapActions } from "./useMapMachine";
import { useMapSearchParams } from "./useMapSearchParams";
import type { ViewportInsets } from "./useViewportInsets";

interface UseMapDeepLinkOptions {
  mapRef: RefObject<MapRef | null>;
  detailDrawerRef: RefObject<PlaceDetailsDrawerRef | null>;
  mapReady: boolean;
  isDesktop: boolean;
  hasSidebar: boolean;
  /** The map's measured box (`useViewportInsets`), for the flyTo offset. */
  insets?: ViewportInsets | null;
  /** Shared ref from useMapPlaceSelection — true when a place was just
   *  selected programmatically (click/search result), so the deep-link
   *  effect should skip fetching. */
  isManualSelectionRef: MutableRefObject<boolean>;
}

/**
 * Handles deep-link place loading.
 *
 * When placeId appears in the URL from a true deep link (direct navigation,
 * back/forward, shared URL), fetches the place data and flies to it.
 * Skips when placeId was set programmatically by handleSelectPlace.
 */
export function useMapDeepLink({
  mapRef,
  detailDrawerRef,
  mapReady,
  isDesktop,
  hasSidebar,
  insets,
  isManualSelectionRef,
}: UseMapDeepLinkOptions) {
  const mapActions = useMapActions();
  // Read at fly time, not a dependency: a first measurement landing while
  // the place is still being fetched must not cancel the fly (the effect's
  // cleanup would, and the handled-id guard would then skip the re-run).
  const insetsRef = useRef(insets);
  useEffect(() => {
    insetsRef.current = insets;
  }, [insets]);
  const { fetchPlaceByIdAction } = usePlaceActions();
  const { placeId } = useMapSearchParams();
  const deepLinkHandledRef = useRef<string | null>(null);

  useEffect(() => {
    if (!placeId || !mapReady || deepLinkHandledRef.current === placeId) return;
    deepLinkHandledRef.current = placeId;

    // Skip if this placeId was set programmatically (click/search result)
    if (isManualSelectionRef.current) {
      isManualSelectionRef.current = false;
      return;
    }

    // True deep link — fetch and fly
    let cancelled = false;
    fetchPlaceByIdAction(placeId).then((place) => {
      if (cancelled || !place) return;
      if (!isDesktop) {
        detailDrawerRef.current?.setMiddle();
      }
      mapActions.selectPlace(place as PlaceResult);
      const [lng, lat] = place.location.coordinates;
      const map = mapRef.current?.getMap();
      if (isDesktop && map) {
        // F-181: the pane's rule, so In view keeps the view it is of: no
        // move while the place is in sight, a pan at the same zoom when it
        // is under the pane, the neighbourhood zoom only from off the map.
        const canvas = map.getCanvasContainer();
        const zoom = deepLinkZoom(
          map.project([lng, lat]),
          {
            width: canvas.clientWidth,
            height: canvas.clientHeight,
            paneWidth: DETAIL_PANEL_WIDTH,
          },
          map.getZoom(),
        );
        if (zoom === null) return;
        mapRef.current?.flyTo({
          center: [lng, lat],
          zoom,
          duration: 800,
          offset: getDrawerOffset(isDesktop, hasSidebar, insetsRef.current),
        });
        return;
      }
      mapRef.current?.flyTo({
        center: [lng, lat],
        zoom: 16,
        duration: 800,
        offset: getDrawerOffset(isDesktop, hasSidebar, insetsRef.current),
      });
    });

    return () => {
      cancelled = true;
    };
  }, [
    placeId,
    mapReady,
    mapActions,
    fetchPlaceByIdAction,
    isDesktop,
    hasSidebar,
    isManualSelectionRef,
    mapRef,
    detailDrawerRef,
  ]);
}
