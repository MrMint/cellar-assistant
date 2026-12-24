"use client";

import {
  type MutableRefObject,
  type RefObject,
  useEffect,
  useRef,
} from "react";
import type { MapRef } from "react-map-gl/maplibre";
import { notify } from "@/components/app/notify";
import { usePlaceActions } from "../actions";
import { paneCameraFor, paneViewOf } from "../maplibre/pane-camera";
import type { PlaceDetailsDrawerRef } from "../places/PlaceDetailsDrawer";
import { PLACE_GONE_TOAST } from "../places/place-gone";
import {
  chromePadding,
  DETAIL_PANEL_WIDTH,
  getDrawerOffset,
} from "../utils/layout";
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
  /** R-17: how many times the person has moved the map themselves. */
  handMovesRef: RefObject<number>;
  /** R-585: the place a plan's fit already left room for: no move for it. */
  planFittedForRef?: RefObject<string | null>;
}

/**
 * Handles deep-link place loading.
 *
 * When placeId appears in the URL from a true deep link (direct navigation,
 * back/forward, shared URL), fetches the place data and flies to it.
 * Skips when placeId was set programmatically by handleSelectPlace. If the
 * person moves the map while the place loads, it opens without the flight
 * (R-17).
 */
export function useMapDeepLink({
  mapRef,
  detailDrawerRef,
  mapReady,
  isDesktop,
  hasSidebar,
  insets,
  isManualSelectionRef,
  handMovesRef,
  planFittedForRef,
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
  const { placeId, setPlaceId } = useMapSearchParams();
  // A new function each render: not a dependency.
  const setPlaceIdRef = useRef(setPlaceId);
  setPlaceIdRef.current = setPlaceId;
  const deepLinkHandledRef = useRef<string | null>(null);
  // Counted from when the link came, not from when the map was ready for it.
  const movesAtLinkRef = useRef(0);
  // biome-ignore lint/correctness/useExhaustiveDependencies: each placeId is a new link.
  useEffect(() => {
    movesAtLinkRef.current = handMovesRef.current;
  }, [placeId, handMovesRef]);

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
    void fetchPlaceByIdAction(placeId).then((place) => {
      if (cancelled || !place) return;
      if (place === "gone") {
        // R-580: as the place's own page says it. The same link can come again.
        deepLinkHandledRef.current = null;
        notify(PLACE_GONE_TOAST);
        void setPlaceIdRef.current(null);
        return;
      }
      if (!isDesktop) {
        detailDrawerRef.current?.setMiddle();
      }
      mapActions.selectPlace(place);
      if (handMovesRef.current !== movesAtLinkRef.current) return;
      if (planFittedForRef?.current === placeId) {
        planFittedForRef.current = null;
        return;
      }
      const [lng, lat] = place.location.coordinates;
      const map = mapRef.current?.getMap();
      if (isDesktop && map) {
        // F-181: the pane's rule, so In view keeps the view it is of: no
        // move while the place is in sight, a pan at the same zoom when it
        // is under the pane, the neighbourhood zoom only from off the map.
        // F-244: measured on the map's own box (`paneCameraFor`).
        const camera = paneCameraFor(map, [lng, lat], DETAIL_PANEL_WIDTH);
        if (camera.kind === "stay") return;
        if (camera.kind === "pan") {
          map.panBy(camera.by, { duration: 800 });
          return;
        }
        mapRef.current?.flyTo({
          center: [lng, lat],
          zoom: camera.zoom,
          duration: 800,
          offset: [paneViewOf(map, DETAIL_PANEL_WIDTH).paneWidth / 2, 0],
        });
        return;
      }
      mapRef.current?.flyTo({
        center: [lng, lat],
        zoom: 16,
        duration: 800,
        // VB-2: a place just added is flown to while the Add a place sheet's
        // padding eases off. A flight stops that ease where it is, so it
        // carries the padding to end on, or the place lands off the top.
        padding: chromePadding({ desktop: false }),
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
    handMovesRef,
    planFittedForRef,
    mapRef,
    detailDrawerRef,
  ]);
}
