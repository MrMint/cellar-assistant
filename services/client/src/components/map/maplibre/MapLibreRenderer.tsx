"use client";

import type * as GeoJSON from "geojson";
import "maplibre-gl/dist/maplibre-gl.css";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  AttributionControl,
  Map as MapGL,
  type MapLayerMouseEvent,
  type MapRef,
} from "react-map-gl/maplibre";
import { ICON_STROKE, MyLocation } from "@/components/app/icons";
import { useAppKey } from "@/components/app/overlays/app-keys";
import { GlassDisc } from "@/components/app/overlays/GlassDisc";
import { afterHistorySettles } from "@/components/app/overlays/layers";
import { useOnline } from "@/components/app/overlays/OfflineStrip";
import { NotFoundMessage } from "@/components/shell/NotFoundMessage";
import { breakpointUp, useMediaQuery } from "@/hooks/useMediaQuery";
import type { CachedLocation } from "@/lib/geo-cookie/parse";
import { useResolvedTheme } from "@/lib/theme/client";
import { cn } from "@/lib/utils";
import { useWantToGoPlaceIds } from "../../want-to-try/useWantToGoPlaceIds";
import { DOCK_PEEK_PX, type DockDetent } from "../core/dock";
import { LocationPrePrompt } from "../core/LocationPrePrompt";
import { MapBottomStack } from "../core/MapBottomStack";
import { MapErrorBanner } from "../core/MapErrorBanner";
import { MapPlacesColumn, MapPlacesDock } from "../core/MapPlaces";
import { MapShell } from "../core/MapShell";
import { MapLoadingChip } from "../core/MapStatusPill";
import { hitsToFrame, quickLookIndex } from "../core/map-places";
import { extentOf, moveTo, type OwnPoint } from "../core/own-places";
import { PlaceQuickLook, quickLookFor } from "../core/PlaceQuickLook";
import { CheckedPicks } from "../desktop/CheckedPicks";
import { EdgeCounts } from "../desktop/EdgeCounts";
import { MapPlacePane } from "../desktop/MapPlacePane";
import { mapSortLabel } from "../desktop/MapSortPopover";
import { isPicking, refusePick, useMapDesk } from "../desktop/map-desk";
import {
  LOCATION_DENIED_MESSAGE,
  LOCATION_FAILED_MESSAGE,
  locationButtonAction,
  locationPrePromptVisible,
} from "../hooks/geolocation-store";
import { hrefFollowingCamera, placePageHref } from "../hooks/map-url";
import { useGeolocation } from "../hooks/useGeolocation";
import { useMapDeepLink } from "../hooks/useMapDeepLink";
import { useMapInitialFlight } from "../hooks/useMapInitialFlight";
import { useMapList } from "../hooks/useMapList";
import {
  useMapActions,
  useMapCore,
  useMapData as useMapDataFromXState,
  useMapFilters,
  useMapPinPlacement,
  useMapUI,
} from "../hooks/useMapMachine";
import { useMapPlaceSelection } from "../hooks/useMapPlaceSelection";
import { useMapSearchParams } from "../hooks/useMapSearchParams";
import { addedOnList } from "../hooks/usePlaceRanks";
import { useSearchParamsSync } from "../hooks/useSearchParamsSync";
import { useViewportInsets } from "../hooks/useViewportInsets";
import { AddPlaceSheet } from "../places/AddPlaceSheet";
import { mapPaddingFor } from "../places/add-place-sheet";
import { CenterPinOverlay } from "../places/CenterPinOverlay";
import type { PlaceDetailsDrawerRef } from "../places/PlaceDetailsDrawer";
import { PlanPanel } from "../places/PlanPanel";
import { writeCamera } from "../state/map-camera";
import { readMapReturn, writeMapReturn } from "../state/map-return";
import type { PlaceResult } from "../types";
import {
  chromePadding,
  DETAIL_PANEL_WIDTH,
  deskFitPadding,
  getDrawerOffset,
  phoneFitPadding,
  phoneFloats,
} from "../utils/layout";
import { basemapFor, basemapStyle, MAP_CANVAS_BACKGROUND } from "./basemap";
import {
  INTERACTIVE_LAYER_IDS,
  LAYER_IDS,
  NEAREST_PLACE_LAYER_IDS,
} from "./constants";
import { useMapBoundsML } from "./hooks/useMapBoundsML";
import { useMapInteraction } from "./hooks/useMapInteraction";
import { LOCATE_ZOOM, locateCamera } from "./locate-view";
import { MapZoomControl } from "./MapZoomControl";
import { ATTRIBUTION_CLASSES, MAP_CONTROL_EDGE } from "./map-chrome";
import { DOT_TAP_PX } from "./mark-size";
import {
  holdLocationFlight,
  listViewReady,
  nearestZoom,
  OPENING_FIT_WAIT_MS,
  type OpeningFit,
  OWN_PLACES_WAIT_MS,
  openingView,
} from "./opening-view";
import { PlacesTileLayers } from "./PlacesTileLayers";
import { PlanRouteLayer } from "./PlanRouteLayer";
import { type MapTheme, mapPalette } from "./palette";
import {
  PANE_MARGIN,
  paneCameraFor,
  paneViewOf,
  planFitPadding,
} from "./pane-camera";
import {
  DOT_MATCH_PX,
  nearestTapTarget,
  placeAtDot,
  resolveTap,
} from "./places-layers";
import { SearchHitsLayer } from "./SearchHitsLayer";
import { SelectedPlaceLayer } from "./SelectedPlaceLayer";
import { placeFromTile, type TileView, tileFiltersFor } from "./tile-view";
import { rereadPlaces } from "./tiles";
import { UserLocationLayer } from "./UserLocationLayer";
import { MAPLIBRE_WORKER_URL } from "./workerUrl";

const NO_HITS: readonly PlaceResult[] = [];

interface MapLibreRendererProps {
  userId: string;
  cachedLocation?: CachedLocation | null;
}

/** FS-1: how long the map rests before the sheet's pin moves to it. */
const PIN_SETTLE_MS = 400;

/** The map's own height, measured: the dock's detents come from it. */
function useHeightOf(element: HTMLElement | null): number {
  const [height, setHeight] = useState(0);
  useEffect(() => {
    if (!element) return;
    const update = () => setHeight(element.clientHeight);
    update();
    const observer =
      typeof ResizeObserver === "undefined" ? null : new ResizeObserver(update);
    observer?.observe(element);
    return () => observer?.disconnect();
  }, [element]);
  return height;
}

/** Room for a mark at the edge of the view on you (MAP-6). */
const MARK_ROOM_PX = 32;

/** Before the first measure: a phone's map, roughly. */
const FALLBACK_MAP_HEIGHT = 700;

/**
 * N20/N22: the attribution is a licensing obligation. On a phone it sits at
 * the bottom left riding just above the dock's edge (Map board; F-67, F-68),
 * clear of the dock, the tab bar, a list's bar and the status pill at the
 * top; from md it sits at the foot, beside the zoom discs.
 */
export const ATTRIBUTION_POSITION = {
  phone: "bottom-left",
  desktop: "bottom-right",
} as const satisfies Record<"phone" | "desktop", string>;

/**
 * The Map (Map board; desktop/Places 13). On a phone, the map fills the
 * content area under the dock (search, kind chips, the list in view); a pin
 * or a row opens the quick look, and Open page the place page (FR-14); a
 * `?placeId=` link opens the drawer. From `md`, the list is a column beside the map and a place opens
 * in the desktop pane over the map's left edge (P2's `PlacePane`, L32). The
 * map's style and pins follow the app's theme (L23), and Map options can
 * switch the map alone.
 */
export function MapLibreRenderer({
  userId,
  cachedLocation,
}: MapLibreRendererProps) {
  const mapRef = useRef<MapRef>(null);
  const detailDrawerRef = useRef<PlaceDetailsDrawerRef>(null);
  const [mapReady, setMapReady] = useState(false);
  // The map's own box: the drawer's offsets come from where it sits.
  const [container, setContainer] = useState<HTMLDivElement | null>(null);
  const insets = useViewportInsets(container);
  const mapHeight = useHeightOf(container);

  // XState hooks
  const mapCore = useMapCore();
  const mapUI = useMapUI();
  const mapActions = useMapActions();
  const mapFilters = useMapFilters();
  const { isPlacing } = useMapPinPlacement();
  // The desktop map's shared hover, picks and plan (map-desk, DSB-24).
  const desk = useMapDesk();
  const isDesktop = useMediaQuery(breakpointUp("md"));
  const hasSidebar = useMediaQuery("(min-width: 600px)");

  // URL state sync
  const searchParams = useMapSearchParams();
  useSearchParamsSync(searchParams);

  const { geocodeTarget } = useMapDataFromXState();

  // X08: the viewer's want-to-go places, drawn as badged pins.
  const wantToGo = useWantToGoPlaceIds();

  // MapLibre-specific hooks
  const { bounds, handleBoundsChange } = useMapBoundsML();
  useMapInteraction(mapRef, mapReady);

  // Geolocation (survives remounts via module-level store). D14: asked for
  // when the map opens, but only after our own one-line reason.
  const geolocation = useGeolocation();
  const { location: userLocation, loading: locationLoading } = geolocation;
  // L22: a fix, or the cached one the map mounts on, means the map opens on you.
  const located = userLocation !== null || cachedLocation != null;
  const showLocationPrePrompt = locationPrePromptVisible(geolocation);
  const origin = useMemo(
    () =>
      userLocation
        ? { latitude: userLocation.latitude, longitude: userLocation.longitude }
        : null,
    [userLocation],
  );

  // The list the dock, the column, the quick look and the pins share.
  // H5C-mapa-2 (DSB-3): the list is `mapInView`'s, rows and count from one
  // query; the tiles no longer narrow it to the points they draw.
  // F-281: until the opening fit has landed, the list holds its skeleton
  // and asks nothing, so its first answer is the fitted view's.
  const [openingFit, setOpeningFit] = useState<OpeningFit>({
    kind: "deciding",
  });
  const boundsRef = useRef(bounds);
  boundsRef.current = bounds;
  const list = useMapList({
    bounds: bounds ?? null,
    origin,
    userId,
    viewReady: listViewReady(openingFit, bounds),
  });
  // What the tiles draw in view (the selected pin's own layer reads it).
  const [tileView, setTileView] = useState<TileView | null>(null);

  // Every place the map has listed this visit, so a pick stays a stop
  // (name, point) after the map moves off it (Map-desktop `plan`).
  const { picks, hoveredId, planOpen, remember, placeOf } = desk;
  remember(list.places);
  if (mapUI.selectedPlace) remember([mapUI.selectedPlace]);
  // What is noted grows with the list: re-read it when the list changes.
  // biome-ignore lint/correctness/useExhaustiveDependencies: list.places stands in for what is noted.
  const planStops = useMemo(
    () => picks.flatMap((id) => placeOf(id) ?? []),
    [picks, placeOf, list.places],
  );
  // The lit pins: the one the pointer is on (here or on its row), the picks.
  const lit = useMemo(
    () =>
      hoveredId !== null && !picks.includes(hoveredId)
        ? [...picks, hoveredId]
        : picks,
    [picks, hoveredId],
  );

  // L23: the map follows the app's theme; Map options switch the map alone
  // until the theme next changes.
  const appTheme = useResolvedTheme();
  useEffect(() => {
    mapActions.setDarkMode(appTheme === "dark");
  }, [appTheme, mapActions]);
  const mapTheme: MapTheme = mapCore.isDarkMode ? "dark" : "light";
  const palette = useMemo(() => mapPalette(mapTheme), [mapTheme]);

  /** N22: the searched name Add a place carries into the sheet's form. */
  const [addName, setAddName] = useState("");
  /** FS-1: where the sheet's pin stands — the map's settled (padded) centre. */
  const [pinAt, setPinAt] = useState<{
    latitude: number;
    longitude: number;
  } | null>(null);
  /** FS-1: the sheet's size along the edge it covers, for the map's padding. */
  const [sheetPx, setSheetPx] = useState(0);
  // XC-3: a sheet opened from the phone's card stays as the map turns wide. The
  // pane waits for it to close: opened over it, the pane would take its Back.
  const [cardListOpen, setCardListOpen] = useState(false);

  // O-6, W-13: the map opens on your places; it flies to you only when you
  // have none (or they never arrive: no place lists).
  const [ownWaitOver, setOwnWaitOver] = useState(false);
  useEffect(() => {
    const timer = setTimeout(() => setOwnWaitOver(true), OWN_PLACES_WAIT_MS);
    return () => clearTimeout(timer);
  }, []);

  // R-17: once the person has moved the map, only their own tap moves it.
  // "asked" is a tap on the location since: the flight to them may land, the
  // opening fit still may not.
  const [hand, setHand] = useState<"none" | "moved" | "asked">("none");
  // R-31: Go to my location was tapped before there was one. It moves the map
  // when it comes, unless the person moves the map or opens something first,
  // or it is refused or can't be found.
  const [locating, setLocating] = useState(false);
  const handMovesRef = useRef(0);
  const takeMap = useCallback(() => {
    handMovesRef.current += 1;
    setLocating(false);
    setHand("moved");
  }, []);
  const endWait = useCallback(() => {
    setLocating(false);
    setHand((was) => (was === "asked" ? "moved" : was));
  }, []);
  const locationDenied = geolocation.permission === "denied";
  useEffect(() => {
    if (locationDenied) setLocating(false);
  }, [locationDenied]);
  // R-44: timed out or unavailable. The browser goes on looking, and what it
  // finds later is no answer to this tap.
  const locationFailed = !locationLoading && geolocation.error !== null;
  useEffect(() => {
    if (!locating || locationDenied || !locationFailed) return;
    endWait();
    mapActions.setError(LOCATION_FAILED_MESSAGE);
  }, [locating, locationDenied, locationFailed, endWait, mapActions]);
  // R-44: a place, a list or Add a place opened since is where the person is
  // now. The map's own flight to it still goes (it is no hand move).
  const openedPlaceId = searchParams.placeId;
  useEffect(() => {
    if (openedPlaceId === null) return;
    setLocating(false);
    setHand("moved");
  }, [openedPlaceId]);
  // R-49: Add a place ends only the tap's wait. The map's own first flight
  // to the person still goes, and the pin with it.
  useEffect(() => {
    if (isPlacing) endWait();
  }, [isPlacing, endWait]);
  // biome-ignore lint/correctness/useExhaustiveDependencies: each list is a new opening.
  useEffect(() => endWait(), [searchParams.list, endWait]);
  const { request: requestLocation } = geolocation;
  const askForLocation = useCallback(() => {
    setHand((was) => (was === "moved" ? "asked" : was));
    requestLocation();
  }, [requestLocation]);

  // Initial flight + view state
  // F-19: one kept camera per map: the plain map, or a list's link.
  const cameraKey = searchParams.list ?? "";
  const cameraKeyRef = useRef(cameraKey);
  cameraKeyRef.current = cameraKey;
  // MAP-6: the view on you holds your nearest places, clear of the dock.
  const { points: ownPoints } = list.own;
  const mapWidth = container?.clientWidth ?? 0;
  const zoomOnYou = useCallback(
    (at: { latitude: number; longitude: number }) =>
      nearestZoom({
        at,
        points: ownPoints,
        halfPx:
          Math.min(
            mapWidth / 2,
            (mapHeight || FALLBACK_MAP_HEIGHT) / 2 -
              (isDesktop ? 0 : DOCK_PEEK_PX),
          ) - MARK_ROOM_PX,
      }),
    [ownPoints, mapWidth, mapHeight, isDesktop],
  );
  const {
    initialViewState,
    isLocationReady,
    restored: cameraRestored,
  } = useMapInitialFlight({
    cameraKey,
    mapRef,
    mapReady,
    userLocation,
    locationLoading,
    cachedLocation,
    zoomFor: zoomOnYou,
    asked: locating,
    onAskedFlight: takeMap,
    // F-191: a list's link opens on the list, not on you.
    suppressFlight:
      hand === "moved" ||
      holdLocationFlight({
        listLink: searchParams.list !== null,
        located,
        ownLoaded: list.own.loaded || ownWaitOver,
        ownCount: list.own.points.length,
      }),
  });

  // Place selection ↔ URL coordination
  const {
    handleSelectPlace,
    handleCloseDrawer,
    closeDrawerThen,
    isManualSelectionRef,
  } = useMapPlaceSelection({
    isDesktop,
    detailDrawerRef,
  });

  // Deep link: URL placeId → fetch + fly
  // R-585: the place whose pane the plan's fit left room for before it opened.
  const planFittedForRef = useRef<string | null>(null);
  useMapDeepLink({
    mapRef,
    detailDrawerRef,
    mapReady,
    isDesktop,
    hasSidebar,
    insets,
    isManualSelectionRef,
    handMovesRef,
    planFittedForRef,
  });

  // The dock rests at two and a half rows; a search lifts it to full.
  // MAP-13: Back from a place's page opens the card and the height it left.
  const [returned] = useState(readMapReturn);
  const [detent, setDetent] = useState<DockDetent>(returned?.detent ?? "rest");
  const queried = useRef(returned !== null);
  useEffect(() => {
    if (list.query === "") return;
    // A search Back restores keeps the height it was left at.
    if (queried.current) {
      queried.current = false;
      return;
    }
    setDetent("full");
  }, [list.query]);

  // The quick look's place, held by id (phone): the list re-sorts on every
  // location fix, so an index could swap the open card (F-193).
  const [peekId, setPeekId] = useState<string | null>(returned?.peekId ?? null);
  const peek = quickLookIndex(list.places, peekId);
  const setPeek = useCallback(
    (index: number | null) =>
      setPeekId(index === null ? null : (list.places[index]?.id ?? null)),
    [list.places],
  );
  // A `?placeId=` deep link opens the drawer: the quick look gives way.
  useEffect(() => {
    if (searchParams.placeId) setPeekId(null);
  }, [searchParams.placeId]);

  useEffect(() => {
    if (!isDesktop) writeMapReturn({ peekId, detent });
  }, [isDesktop, peekId, detent]);

  // MAP-7: the place the phone's card is on: marked, and brought into the
  // strip of map above the card.
  const cardId = isDesktop || peek === null ? null : peekId;
  const cardPlace = peek === null ? null : (list.places[peek] ?? null);
  const cardPlaceRef = useRef(cardPlace);
  cardPlaceRef.current = cardPlace;
  useEffect(() => {
    const map = mapRef.current?.getMap();
    const place = cardPlaceRef.current;
    if (cardId === null || !place || !map || !mapReady) return;
    const box = map.getContainer().getBoundingClientRect();
    const card = document.querySelector('[data-slot="place-quick-card"]');
    // The card grows once its tiles answer, so it counts as half the map.
    const covered = Math.min(
      box.height - 2 * PANE_MARGIN - 1,
      Math.max(
        box.height / 2,
        card ? box.bottom - card.getBoundingClientRect().top : 0,
      ),
    );
    const at = place.location.coordinates;
    const camera = paneCameraFor(map, [at[0], at[1]], 0, covered);
    if (camera.kind === "pan") map.panBy(camera.by, { duration: 600 });
    if (camera.kind === "fly") {
      map.flyTo({
        center: [at[0], at[1]],
        zoom: camera.zoom,
        duration: 600,
        offset: [0, -covered / 2],
      });
    }
  }, [cardId, mapReady]);

  // FR-14 (W3-12): Open page is the place's page; on a list's map it names
  // the list, so the page's rank is the rank the card showed (H5-85).
  const fromList = searchParams.list;
  const placeHref = useCallback(
    (place: PlaceResult) => placePageHref(place.id, fromList),
    [fromList],
  );

  // Place lookup: on a tap we look up the full PlaceResult by id, in the
  // list's places (In view, or a search's hits). The map no longer runs its
  // own browse of the box (mapperf P5), so the list is the one copy.
  const placeLookup = useMemo(() => {
    const lookup = new Map<string, PlaceResult>();
    for (const place of list.places) lookup.set(place.id, place);
    return lookup;
  }, [list.places]);
  // ── Sync effects ─────────────────────────────────────────────────────

  // Update XState when userLocation changes
  useEffect(() => {
    if (userLocation) {
      mapActions.setUserLocation(userLocation);
    }
  }, [userLocation, mapActions]);

  // Sync debounced bounds to XState (triggers data fetches)
  useEffect(() => {
    if (bounds) {
      mapActions.setBounds(bounds);
    }
  }, [bounds, mapActions]);

  // Fly to geocoded address when an address search resolves.
  // After flyTo completes, onMoveEnd fires → bounds update → bounded search.
  useEffect(() => {
    if (geocodeTarget && mapRef.current && mapReady) {
      takeMap();
      mapRef.current.flyTo({
        center: [geocodeTarget.longitude, geocodeTarget.latitude],
        zoom: 16,
        duration: 800,
      });
      mapActions.clearGeocodeTarget();
    }
  }, [geocodeTarget, mapReady, mapActions, takeMap]);

  // Keep the selected place current when the list's copy of it changes.
  useEffect(() => {
    const selectedPlace = mapUI.selectedPlace;
    if (!selectedPlace) return;
    const updatedPlace = placeLookup.get(selectedPlace.id);
    if (updatedPlace && updatedPlace !== selectedPlace) {
      mapActions.updateSelectedPlace(updatedPlace);
    }
  }, [placeLookup, mapUI.selectedPlace, mapActions]);

  // ── Event handlers ───────────────────────────────────────────────────

  const handleMapLoad = useCallback(() => {
    const map = mapRef.current?.getMap();
    if (!map) return;

    // Report initial bounds so XState can fetch data immediately
    const b = map.getBounds();
    handleBoundsChange({
      north: b.getNorth(),
      south: b.getSouth(),
      east: b.getEast(),
      west: b.getWest(),
    });
    mapActions.setZoom(map.getZoom());
    mapActions.initialize();
    setMapReady(true);
  }, [mapActions, handleBoundsChange]);

  const isPlacingRef = useRef(isPlacing);
  isPlacingRef.current = isPlacing;
  const pinTimerRef = useRef<ReturnType<typeof setTimeout>>(null);
  useEffect(
    () => () => {
      if (pinTimerRef.current) clearTimeout(pinTimerRef.current);
    },
    [],
  );

  const handleMoveEnd = useCallback(() => {
    const map = mapRef.current?.getMap();
    if (!map) return;

    const b = map.getBounds();
    handleBoundsChange({
      north: b.getNorth(),
      south: b.getSouth(),
      east: b.getEast(),
      west: b.getWest(),
    });
    mapActions.setZoom(map.getZoom());
    // F-19: where the map came to rest, so Back from a place opens here.
    const center = map.getCenter();
    writeCamera(
      {
        longitude: center.lng,
        latitude: center.lat,
        zoom: map.getZoom(),
        bearing: map.getBearing(),
        pitch: map.getPitch(),
      },
      cameraKeyRef.current,
    );
    // C2-10: a map opened from a `?lat&lng&z` link keeps its URL on the
    // camera, so Back returns where you had panned, not to the link's view.
    const followed = hrefFollowingCamera(window.location.href, {
      longitude: center.lng,
      latitude: center.lat,
      zoom: map.getZoom(),
    });
    if (followed !== null) {
      window.history.replaceState(window.history.state, "", followed);
    }
    // FS-1: the sheet's pin follows the map; the form re-drafts from it
    // (its lookups cost quota, so once the map has rested, not per nudge).
    if (isPlacingRef.current) {
      if (pinTimerRef.current) clearTimeout(pinTimerRef.current);
      pinTimerRef.current = setTimeout(() => {
        const center = map.getCenter();
        setPinAt({ latitude: center.lat, longitude: center.lng });
      }, PIN_SETTLE_MS);
    }
  }, [handleBoundsChange, mapActions]);

  // F-110: the camera the desktop pane moved the map from, put back when
  // the pane closes; null when the pane never moved it, or the person has
  // moved the map since.
  const paneCameraRef = useRef<{
    center: [number, number];
    zoom: number;
  } | null>(null);
  const flyToPlace = useCallback(
    (place: PlaceResult) => {
      if (!mapRef.current) return;
      const [lng, lat] = place.location.coordinates;
      const map = mapRef.current.getMap();
      const currentZoom = map?.getZoom() ?? 15;
      if (isDesktop && map) {
        // F-110, F-244: opening a row of In view keeps the view the list
        // is of: no move while the place is in sight beside the pane, the
        // least pan at the same zoom when it is under it, the neighbourhood
        // zoom only for a place off the map.
        const camera = paneCameraFor(map, [lng, lat], DETAIL_PANEL_WIDTH);
        if (camera.kind === "stay") return;
        if (paneCameraRef.current === null) {
          const center = map.getCenter();
          paneCameraRef.current = {
            center: [center.lng, center.lat],
            zoom: currentZoom,
          };
        }
        if (camera.kind === "pan") {
          map.panBy(camera.by, { duration: 600 });
          return;
        }
        mapRef.current.flyTo({
          center: [lng, lat],
          zoom: camera.zoom,
          duration: 600,
          offset: [paneViewOf(map, DETAIL_PANEL_WIDTH).paneWidth / 2, 0],
        });
        return;
      }
      mapRef.current.flyTo({
        center: [lng, lat],
        zoom: Math.max(currentZoom, 15),
        duration: 600,
        offset: getDrawerOffset(isDesktop, hasSidebar, insets),
      });
    },
    [isDesktop, hasSidebar, insets],
  );

  /**
   * Opening a place: on a phone the quick look over the list (or straight
   * to its sheet when it is not in the list); on desktop the pane.
   */
  const openPlace = useCallback(
    (place: PlaceResult) => {
      takeMap();
      if (!isDesktop) {
        if (list.places.some((p) => p.id === place.id)) {
          setPeekId(place.id);
          return;
        }
      }
      handleSelectPlace(place);
      flyToPlace(place);
    },
    [isDesktop, list.places, handleSelectPlace, flyToPlace, takeMap],
  );

  // F-110: closing the pane (Esc, Close, Back) puts back the view it moved
  // the map from, and with it the list of what is in view.
  const deskPaneOpen = isDesktop && mapUI.isDrawerOpen;
  useEffect(() => {
    if (deskPaneOpen) return;
    const camera = paneCameraRef.current;
    paneCameraRef.current = null;
    if (camera === null) return;
    mapRef.current?.flyTo({ ...camera, duration: 600 });
  }, [deskPaneOpen]);

  // W2-D7: where the map draws a point, for the town chips' cover test.
  const projectPoint = useMemo(
    () =>
      mapReady
        ? ([lng, lat]: [number, number]) => {
            const p = mapRef.current?.getMap()?.project([lng, lat]);
            return p ? { x: p.x, y: p.y } : { x: -1e9, y: -1e9 };
          }
        : null,
    [mapReady],
  );

  // F-26: a tap that hits no mark opens the nearest place within DOT_TAP_PX
  // (a dot is not a button; the In view list is the keyboard way). C2-9: an
  // unnamed dot counts too, so the place under the finger opens, never a
  // named one beside it.
  const nearestPlaceAt = useCallback((e: MapLayerMouseEvent) => {
    const map = mapRef.current?.getMap();
    if (!map) return null;
    const layers = NEAREST_PLACE_LAYER_IDS.filter((id) => map.getLayer(id));
    if (layers.length === 0) return null;
    const { x, y } = e.point;
    const r = DOT_TAP_PX;
    const near = map.queryRenderedFeatures(
      [
        [x - r, y - r],
        [x + r, y + r],
      ],
      { layers: [...layers] },
    );
    return nearestTapTarget(
      near,
      e.point,
      ([lng, lat]) => map.project([lng, lat]),
      r,
      LAYER_IDS.DOTS,
    );
  }, []);

  // C2-9: the place a tapped unnamed dot stands for: In view's row drawn at
  // it, else the first page of a box a dot-match wide around it.
  const { places: listPlaces, placesIn } = list;
  const placeAtTappedDot = useCallback(
    async (dot: { lng: number; lat: number }) => {
      const map = mapRef.current?.getMap();
      if (!map) return null;
      const project = ([lng, lat]: readonly [number, number]) =>
        map.project([lng, lat]);
      const at = map.project([dot.lng, dot.lat]);
      const listed = placeAtDot(listPlaces, at, project);
      if (listed) return listed;
      const r = DOT_MATCH_PX;
      const ne = map.unproject([at.x + r, at.y - r]);
      const sw = map.unproject([at.x - r, at.y + r]);
      const found = await placesIn({
        north: ne.lat,
        east: ne.lng,
        south: sw.lat,
        west: sw.lng,
      });
      return placeAtDot(found, at, project);
    },
    [listPlaces, placesIn],
  );

  const handleClick = useCallback(
    (e: MapLayerMouseEvent) => {
      // Suppress place selection during pin placement mode
      if (isPlacing) return;

      // DSB-24's pin half: ⌘-click (Ctrl on Windows) picks a place for a
      // plan. R-614 (LB55): while one is being picked, so does a plain click.
      const picks =
        isDesktop &&
        (isPicking(desk) || e.originalEvent.metaKey || e.originalEvent.ctrlKey);

      // W2-D9: a place's name never takes a tap from a mark nearer it.
      const target = resolveTap(
        e.features?.[0],
        () => nearestPlaceAt(e),
        LAYER_IDS.PLACE_LABELS,
      );
      if (target?.kind === "dot") {
        void placeAtTappedDot(target).then((place) => {
          if (!place) return;
          if (picks) {
            remember([place]);
            if (!desk.togglePick(place.id)) refusePick();
            return;
          }
          openPlace(place);
        });
        return;
      }
      const feature = target?.feature;

      if (!feature) {
        if (mapUI.isDrawerOpen) {
          // Mobile: collapse to smallest state; Desktop: close
          if (!isDesktop) {
            detailDrawerRef.current?.collapse();
          } else {
            handleCloseDrawer();
          }
        }
        return;
      }

      const props = feature.properties ?? {};
      const [lng, lat] = (feature.geometry as GeoJSON.Point).coordinates;

      if (feature.layer.id === LAYER_IDS.CLUSTERS) {
        // A cluster zooms in past the zoom that folds it (capped at 18).
        takeMap();
        const currentZoom = mapRef.current?.getMap()?.getZoom() ?? 10;
        mapRef.current?.flyTo({
          center: [lng ?? 0, lat ?? 0],
          zoom: Math.min(currentZoom + 3, 18),
          duration: 800,
        });
        return;
      }

      // A place: the list's copy when it has one, else the selected place,
      // else what the tile itself carries (the sheet fetches the rest).
      const placeId = typeof props.id === "string" ? props.id : undefined;
      if (placeId) {
        const place =
          placeLookup.get(placeId) ??
          (mapUI.selectedPlace?.id === placeId
            ? mapUI.selectedPlace
            : placeFromTile(props, [lng ?? 0, lat ?? 0]));
        if (!place) return;
        if (picks) {
          remember([place]);
          // F-115: refused as a row refuses it (one copy, one feel).
          if (!desk.togglePick(place.id)) refusePick();
          return;
        }
        openPlace(place);
      }
    },
    [
      isPlacing,
      nearestPlaceAt,
      placeAtTappedDot,
      mapUI.isDrawerOpen,
      mapUI.selectedPlace,
      handleCloseDrawer,
      openPlace,
      placeLookup,
      isDesktop,
      desk,
      remember,
      takeMap,
    ],
  );

  // Map-desktop `pin-hover`: the pin under the pointer lights, and its row
  // with it (the panel reads `desk.hoveredId`).
  const { setHovered } = desk;
  const hoveredRef = useRef<string | null>(null);
  const handleMouseMove = useCallback(
    (e: MapLayerMouseEvent) => {
      if (!isDesktop) return;
      const feature = e.features?.find(
        (f) => f.layer.id !== LAYER_IDS.CLUSTERS,
      );
      const id =
        typeof feature?.properties?.id === "string"
          ? feature.properties.id
          : null;
      if (id === hoveredRef.current) return;
      hoveredRef.current = id;
      setHovered(id);
    },
    [isDesktop, setHovered],
  );
  const handleMouseOut = useCallback(() => {
    if (hoveredRef.current === null) return;
    hoveredRef.current = null;
    setHovered(null);
  }, [setHovered]);

  // On demand (D14): the location button asks when nobody has yet.
  const handleLocationClick = useCallback(() => {
    if (userLocation && mapRef.current) {
      takeMap();
      // FR-19: the neighbourhood the boards frame, not the street.
      mapRef.current.flyTo(locateCamera(userLocation, zoomOnYou(userLocation)));
      return;
    }
    if (userLocation) return;
    switch (locationButtonAction(geolocation)) {
      case "request":
        setLocating(true);
        askForLocation();
        return;
      case "explain-denied":
        mapActions.setError(LOCATION_DENIED_MESSAGE);
        return;
      case "unsupported":
        mapActions.setError("This browser can't share your location.");
        return;
      case "wait":
        setLocating(true);
        askForLocation();
        return;
    }
  }, [
    userLocation,
    geolocation,
    mapActions,
    zoomOnYou,
    takeMap,
    askForLocation,
  ]);

  // FS-1: Add a place is a sheet over the live map. While it is up the map
  // is padded by the sheet, so the pin (at the padded centre) and
  // `getCenter()` agree; the pin's first spot is wherever the map stood.
  useEffect(() => {
    const map = mapRef.current?.getMap();
    if (!map || !mapReady) return;
    // F-20 (W-D7): on desktop the town chips' row is off the camera too.
    const padding = chromePadding({
      desktop: isDesktop,
      placing: mapPaddingFor(isDesktop, isPlacing && !isDesktop ? sheetPx : 0),
    });
    const now = map.getPadding();
    if (
      now.top === padding.top &&
      now.bottom === padding.bottom &&
      now.left === padding.left &&
      now.right === padding.right
    ) {
      return;
    }
    map.easeTo({ padding, duration: 250 });
  }, [isPlacing, isDesktop, sheetPx, mapReady]);
  useEffect(() => {
    if (!isPlacing) {
      setPinAt(null);
      setAddName("");
      return;
    }
    const center = mapRef.current?.getCenter();
    if (center) setPinAt({ latitude: center.lat, longitude: center.lng });
  }, [isPlacing]);

  // N22: Add a place opens the sheet at the map's centre; a search that found
  // nothing carries its words into the form as the name.
  const { query: listQuery, clearSearch } = list;
  const handleAddPlace = useCallback(() => {
    setAddName(listQuery);
    if (listQuery !== "") clearSearch();
    setPeekId(null);
    // One thing over the map at a time: the open place gives way.
    if (mapUI.isDrawerOpen) closeDrawerThen(mapActions.enterPinPlacement);
    else mapActions.enterPinPlacement();
  }, [listQuery, clearSearch, mapActions, mapUI.isDrawerOpen, closeDrawerThen]);

  // FS-1: `/map?add=1` (a capture sheet's "Add a place") opens the sheet
  // once the map is up.
  // H5-91: the param's parser reads "1" as well as "true".
  const { clearAdd } = searchParams;
  const addRequested = searchParams.add;
  useEffect(() => {
    if (!addRequested || !mapReady) return;
    // The URL first: the sheet's layer pushes a Back entry as it opens, and a
    // URL write still queued then is dropped (see FS-2's selection hook).
    void clearAdd().then(() => mapActions.enterPinPlacement());
  }, [addRequested, mapReady, clearAdd, mapActions]);

  // A created place (or the existing one the duplicate check offered) opens
  // on the map: the sheet goes, and `?placeId=` deep-links to it.
  const { setPlaceId } = searchParams;
  const { retry: rereadList } = list;
  const rereadMap = useCallback(
    () => rereadPlaces(mapRef.current?.getMap(), rereadList),
    [rereadList],
  );
  const handleAddedPlace = useCallback(
    (placeId: string) => {
      mapActions.exitPinPlacement();
      rereadMap();
      // The sheet's layer takes its Back entry off as it closes: the place's
      // `?placeId=` lands on the map's own entry once that pop has.
      afterHistorySettles(() => void setPlaceId(placeId, { history: "push" }));
    },
    [mapActions, rereadMap, setPlaceId],
  );

  // F-33 / F-34: take the map to some of your places.
  const showPoints = useCallback(
    (points: readonly OwnPoint[]) => {
      const extent = extentOf(points);
      const map = mapRef.current;
      if (extent === null || !map) return;
      const move = moveTo(extent);
      if (move.kind === "center") {
        map.flyTo({
          center: [move.longitude, move.latitude],
          zoom: Math.max(map.getZoom(), 14),
          duration: 600,
        });
        return;
      }
      const { west, south, east, north } = move.bounds;
      map.fitBounds(
        [
          [west, south],
          [east, north],
        ],
        {
          duration: 600,
          maxZoom: 15,
          // The phone's dock rests over the map's lower part.
          // F-21 (W-D8): on desktop, room at the sides for a name.
          padding: isDesktop
            ? deskFitPadding()
            : phoneFitPadding(
                mapHeight || FALLBACK_MAP_HEIGHT,
                container ? phoneFloats(container) : undefined,
              ),
        },
      );
    },
    [isDesktop, mapHeight, container],
  );
  const showPointsOnTap = useCallback(
    (points: readonly OwnPoint[]) => {
      takeMap();
      showPoints(points);
    },
    [takeMap, showPoints],
  );

  // O-6, W-13 (F-33, F-191), L22: located, the first view stays on you; not
  // located, once your places are known it is fitted to them; a list's link
  // is fitted to the list's places, and a place link wins.
  const firstViewDoneRef = useRef(false);
  const { own } = list;
  const openedOnList = searchParams.list !== null;
  const openedOnPlace = searchParams.placeId !== null;
  useEffect(() => {
    if (firstViewDoneRef.current || !mapReady || !own.loaded) return;
    firstViewDoneRef.current = true;
    const view = openingView({
      placeLink: openedOnPlace,
      listLink: openedOnList,
      located,
      ownCount: own.points.length,
    });
    const map = mapRef.current?.getMap();
    // F-19: a kept camera is where the person left the map; no fit moves it.
    const you = userLocation ?? cachedLocation ?? null;
    const youZoom = view === "you" && you ? zoomOnYou(you) : LOCATE_ZOOM;
    const widens = youZoom < LOCATE_ZOOM;
    // A tap on the location that has landed (R-31) is theirs too.
    const theirs =
      cameraRestored || hand !== "none" || (locating && userLocation !== null);
    if ((view !== "own" && !widens) || !map || theirs) {
      setOpeningFit({ kind: "done" });
      return;
    }
    // F-281: the list waits for the view this fit lands on (unless it has
    // stopped waiting: a list showing rows never goes back to a skeleton).
    const unlessDone = (next: OpeningFit) => (fit: OpeningFit) =>
      fit.kind === "done" ? fit : next;
    setOpeningFit(unlessDone({ kind: "flying" }));
    if (view === "you" && you) map.flyTo(locateCamera(you, youZoom));
    else showPoints(own.points);
    // Listened for after the fit starts: a move it interrupts (the padding
    // ease) ends synchronously inside it, and its view is not the fit's.
    map.once("moveend", () =>
      setOpeningFit(unlessDone({ kind: "landed", from: boundsRef.current })),
    );
  }, [
    mapReady,
    own,
    openedOnPlace,
    openedOnList,
    located,
    showPoints,
    cameraRestored,
    hand,
    locating,
    userLocation,
    cachedLocation,
    zoomOnYou,
  ]);
  // F-281: never a skeleton for good: places that never come (offline, a
  // failed read) or a fit whose move never ends lets the list ask anyway.
  useEffect(() => {
    if (openingFit.kind === "done") return;
    const timer = window.setTimeout(
      () => setOpeningFit({ kind: "done" }),
      openingFit.kind === "deciding" ? OWN_PLACES_WAIT_MS : OPENING_FIT_WAIT_MS,
    );
    return () => window.clearTimeout(timer);
  }, [openingFit.kind]);

  // A list's link shows that list's places alone (DSB-21: the "Show nearby
  // places" pill is gone in list mode; the list's head has the way back).
  const listTierIds = searchParams.tierLists;
  const listTierKey = listTierIds.join(",");
  useEffect(() => {
    if (!openedOnList) return;
    mapActions.setTierListIds(listTierKey.split(","));
  }, [openedOnList, listTierKey, mapActions]);

  // Map-desktop `plan`: opening the plan fits the map to its stops, padded
  // so their names stay inside the frame (A109).
  const planStopsRef = useRef(planStops);
  planStopsRef.current = planStops;
  const deskPaneOpenRef = useRef(deskPaneOpen);
  deskPaneOpenRef.current = deskPaneOpen;
  const linkedPlaceRef = useRef(searchParams.placeId);
  linkedPlaceRef.current = searchParams.placeId;
  useEffect(() => {
    if (!planOpen || !mapReady) return;
    const map = mapRef.current;
    const stops = planStopsRef.current;
    if (!map || stops.length === 0) return;
    const lngs = stops.map((stop) => stop.location.coordinates[0] ?? 0);
    const lats = stops.map((stop) => stop.location.coordinates[1] ?? 0);
    // The plan's view is not the pane's to undo as it closes.
    paneCameraRef.current = null;
    // R-585: a page that comes back with both opens the pane after this fit.
    const comingPlace = deskPaneOpenRef.current ? null : linkedPlaceRef.current;
    planFittedForRef.current = comingPlace;
    const paneWidth =
      deskPaneOpenRef.current || comingPlace !== null ? DETAIL_PANEL_WIDTH : 0;
    map.fitBounds(
      [
        [Math.min(...lngs), Math.min(...lats)],
        [Math.max(...lngs), Math.max(...lats)],
      ],
      {
        padding: planFitPadding(paneViewOf(map.getMap(), paneWidth)),
        maxZoom: 16,
        duration: 600,
      },
    );
  }, [planOpen, mapReady]);

  // Map-desktop keys (Map-desktop § Keys): + and − zoom, L goes to you.
  const zoomBy = useCallback(
    (by: 1 | -1) => {
      const map = mapRef.current;
      if (!map) return;
      takeMap();
      if (by === 1) map.zoomIn({ duration: 300 });
      else map.zoomOut({ duration: 300 });
    },
    [takeMap],
  );
  const deskKey = (run: () => void) => () => {
    if (!isDesktop) return false;
    run();
  };
  useAppKey(
    "+",
    deskKey(() => zoomBy(1)),
  );
  useAppKey(
    "=",
    deskKey(() => zoomBy(1)),
  );
  useAppKey(
    "-",
    deskKey(() => zoomBy(-1)),
  );
  useAppKey(
    "l",
    deskKey(() => handleLocationClick()),
  );

  // The tiles' filters: the same the list's query gets (`actions.ts`).
  const tileFilters = useMemo(
    () =>
      tileFiltersFor({
        itemTypes: mapFilters.selectedItemTypes,
        // F-18 (FR-5): the kind chips filter clusters too, on the server.
        kinds: list.kinds,
        minRating: mapFilters.minRating,
        visitStatuses: mapFilters.visitStatuses,
        tierListIds: listTierKey === "" ? [] : listTierKey.split(","),
        fromListId: searchParams.list,
      }),
    [
      mapFilters.selectedItemTypes,
      list.kinds,
      mapFilters.minRating,
      mapFilters.visitStatuses,
      listTierKey,
      searchParams.list,
    ],
  );

  const handleMapTheme = useCallback(
    (theme: MapTheme) => mapActions.setDarkMode(theme === "dark"),
    [mapActions],
  );

  // F-146: offline, a look the map never drew online is the paper in that
  // look, not the other look's last map under the app's chrome.
  const online = useOnline();
  const isDarkMode = mapCore.isDarkMode;
  const [lastOnlineStyle, setLastOnlineStyle] = useState<string | null>(null);
  useEffect(() => {
    if (online) setLastOnlineStyle(basemapStyle(isDarkMode));
  }, [online, isDarkMode]);
  const mapStyle = useMemo(
    () => basemapFor({ isDarkMode, online, lastOnline: lastOnlineStyle }),
    [isDarkMode, online, lastOnlineStyle],
  );

  // VB-8: missing or not shared, in the list page's own words (D24).
  if (list.gone) return <NotFoundMessage />;

  // Location loading state
  if (!isLocationReady) {
    // The route's shell with a line over it (X24): the same frame the tap
    // showed, so waiting on the location changes words, not layout.
    return <MapShell status="Getting your location..." />;
  }

  // F-185: a failed places fetch is said once, by the list (desktop's
  // column, the phone dock's pill), never again over the map.
  const errorCard = mapUI.error ? (
    <MapErrorBanner message={mapUI.error} onDismiss={mapActions.clearError} />
  ) : null;
  const prePrompt =
    showLocationPrePrompt && !isPlacing ? (
      <LocationPrePrompt
        onContinue={askForLocation}
        onDismiss={geolocation.dismiss}
      />
    ) : null;

  const placesProps = {
    list,
    origin,
    theme: mapTheme,
    onThemeChange: handleMapTheme,
    onOpen: (index: number) => {
      const place = list.places[index];
      if (place) openPlace(place);
    },
    onAddPlace: handleAddPlace,
    onShowPoints: showPointsOnTap,
    onShowHits: () =>
      showPointsOnTap(
        hitsToFrame(list.places, origin).map((hit) => ({
          lng: hit.location.coordinates[0],
          lat: hit.location.coordinates[1],
          count: 1,
        })),
      ),
  };
  // MAP-2: with a search's hits on the map, only they are.
  const hitsOnMap = list.query !== "" && list.places.length > 0;
  const marked = isDesktop
    ? mapUI.selectedPlace
    : (cardPlace ?? mapUI.selectedPlace);

  // Phone: the quick look's place — peeked from the list, or the selected one.
  const phoneLook = isDesktop
    ? null
    : quickLookFor(
        list.places,
        peek === null ? null : peekId,
        mapUI.isDrawerOpen ? mapUI.selectedPlace : null,
      );

  // Desktop: the open place, and its neighbours in the list.
  const paneIndex =
    mapUI.selectedPlace === null
      ? -1
      : list.places.findIndex((p) => p.id === mapUI.selectedPlace?.id);
  const stepPane = (by: number) => {
    const place = list.places[paneIndex + by];
    if (!place) return;
    handleSelectPlace(place);
    flyToPlace(place);
  };

  return (
    <div data-slot="map-layout" className="flex h-full w-full">
      <CheckedPicks />
      {isDesktop && planOpen && (
        // Map-desktop `plan`: the Plan panel in the list's place; Back
        // brings the list again with the picks kept.
        <PlanPanel
          stops={planStops}
          ranks={list.ranks}
          onRemove={(id) => desk.togglePick(id)}
          onClose={() => desk.setPlanOpen(false)}
        />
      )}
      {isDesktop && (
        // Kept mounted under the plan: its search and scroll survive Back.
        <div className={cn("contents", planOpen && "hidden")}>
          <MapPlacesColumn
            {...placesProps}
            selectedId={mapUI.isDrawerOpen ? mapUI.selectedPlace?.id : null}
          />
        </div>
      )}
      <div
        ref={setContainer}
        data-slot="map-canvas"
        className={cn(
          // `isolate`: every map overlay (the dock, the drawer, the pane,
          // the pin) orders itself inside the map, so the app's own layers —
          // Radix popovers (z-50 on <body>), the tab bar, toasts — draw
          // above all of them.
          "relative isolate h-full min-w-0 flex-1 overflow-hidden",
          // N22: the theme's surface until the first tile, never a cream flash.
          "bg-surface-1",
          // The attribution stays (a licensing obligation).
          ...ATTRIBUTION_CLASSES,
          // Phone: on the dock's edge (`DOCK_EDGE_VAR`, the dock publishes
          // it); the control's own 10 px margin + 2 = the locate disc's 12.
          !isDesktop &&
            "[&_.maplibregl-ctrl-bottom-left]:bottom-[calc(var(--map-dock-edge,0px)+2px)]!",
          mapTheme === "dark" && "[&_.maplibregl-ctrl-attrib-button]:invert!",
        )}
      >
        <MapGL
          ref={mapRef}
          workerUrl={MAPLIBRE_WORKER_URL}
          // F-19/F-20: the first frame has the chrome's padding, so a kept
          // camera's centre (read with it) lands where it was left.
          initialViewState={{
            ...initialViewState,
            padding: chromePadding({ desktop: isDesktop }),
          }}
          mapStyle={mapStyle}
          onLoad={handleMapLoad}
          onMoveEnd={handleMoveEnd}
          onMoveStart={(event) => {
            // F-110: once the person moves the map, the view is theirs;
            // closing the pane no longer puts the old one back.
            if (!event.originalEvent) return;
            paneCameraRef.current = null;
            takeMap();
          }}
          onClick={handleClick}
          onMouseMove={handleMouseMove}
          onMouseOut={handleMouseOut}
          interactiveLayerIds={INTERACTIVE_LAYER_IDS as unknown as string[]}
          maxZoom={22}
          attributionControl={false}
          style={{
            width: "100%",
            height: "100%",
            background: MAP_CANVAS_BACKGROUND,
          }}
        >
          <PlacesTileLayers
            filters={tileFilters}
            kinds={list.kinds}
            wantToGo={wantToGo}
            palette={palette}
            selectedId={marked?.id ?? null}
            hidden={hitsOnMap}
            lit={isDesktop ? lit : undefined}
            route={isDesktop && planOpen ? picks : null}
            bounds={bounds ?? null}
            onView={setTileView}
          />

          {mapReady && isDesktop && planOpen && (
            <PlanRouteLayer stops={planStops} palette={palette} />
          )}

          {mapReady && (
            // Map board `search-map` (H5-90): a search's hits as named pins.
            <SearchHitsLayer
              hits={list.query === "" ? NO_HITS : list.places}
              ranks={list.ranks}
              selectedId={marked?.id ?? null}
              palette={palette}
            />
          )}

          {mapReady && (
            <SelectedPlaceLayer
              // The tiles draw it already when it is a point in view.
              selectedPlace={
                marked !== null &&
                (hitsOnMap || !tileView?.pointIds.has(marked.id))
                  ? marked
                  : null
              }
              palette={palette}
            />
          )}

          {userLocation && (
            <UserLocationLayer location={userLocation} palette={palette} />
          )}

          <AttributionControl
            compact
            position={ATTRIBUTION_POSITION[isDesktop ? "desktop" : "phone"]}
          />
        </MapGL>

        {isDesktop ? (
          <>
            {/* Desktop: the cards over the map's foot, the map's own discs
                at its corner (desktop/Places 13). F-187: "Loading places"
                at the map's top while the list is a skeleton. */}
            <MapLoadingChip
              belowTowns={bounds !== null && list.towns.length > 0}
            />
            <MapBottomStack paneOpen={deskPaneOpen} error={errorCard}>
              {prePrompt}
            </MapBottomStack>
            {/* F-182 (FR-16): the town chips along the top edge; while
                searching they count the search's hits (Map-desktop
                `search`). */}
            {bounds && (
              <EdgeCounts
                towns={list.towns}
                onShowPoints={showPointsOnTap}
                paneOpen={deskPaneOpen}
                // W2-D7: a chip over one of your places lets it through.
                own={list.own.points}
                project={projectPoint}
                viewKey={bounds}
              />
            )}
            <MapZoomControl
              className="absolute right-4 bottom-10 z-[12]"
              onZoomIn={() => zoomBy(1)}
              onZoomOut={() => zoomBy(-1)}
              onLocate={handleLocationClick}
            />
          </>
        ) : (
          <MapPlacesDock
            {...placesProps}
            mapHeight={mapHeight || FALLBACK_MAP_HEIGHT}
            detent={detent}
            onDetentChange={setDetent}
            startDetent={returned?.detent}
            hidden={isPlacing || mapUI.isDrawerOpen}
            above={
              <>
                {errorCard !== null && (
                  <div className="w-full">{errorCard}</div>
                )}
                {prePrompt !== null && (
                  <div className="w-full">{prePrompt}</div>
                )}
                <span data-slot="map-locate">
                  <GlassDisc
                    aria-label="Go to my location"
                    onClick={handleLocationClick}
                    className={MAP_CONTROL_EDGE}
                  >
                    <MyLocation aria-hidden strokeWidth={ICON_STROKE} />
                  </GlassDisc>
                </span>
              </>
            }
          />
        )}

        {/* FS-1: Add a place — the pin over the live map, the sheet beside */}
        {/* From md the dialog has its own strip and pin (DSB-40). */}
        {isPlacing && !isDesktop && (
          <CenterPinOverlay padding={mapPaddingFor(isDesktop, sheetPx)} />
        )}
        {isPlacing && pinAt !== null && (
          <AddPlaceSheet
            latitude={pinAt.latitude}
            longitude={pinAt.longitude}
            initialName={addName}
            desktop={isDesktop}
            onCancel={mapActions.exitPinPlacement}
            onOpenPlace={handleAddedPlace}
            onSize={setSheetPx}
          />
        )}

        {isDesktop
          ? mapUI.selectedPlace !== null && (
              <MapPlacePane
                place={mapUI.selectedPlace}
                onRankChanged={rereadMap}
                open={mapUI.isDrawerOpen && !cardListOpen}
                onClose={handleCloseDrawer}
                onPrevious={paneIndex > 0 ? () => stepPane(-1) : undefined}
                onNext={
                  paneIndex >= 0 && paneIndex < list.places.length - 1
                    ? () => stepPane(1)
                    : undefined
                }
                // FR-16: the page it opens names the list the map came from.
                fromListId={searchParams.list}
                // F-112 (MC-placepane): a list's map counts by rank, and
                // (F-118) says when the place joined that list.
                sortLabel={
                  searchParams.list !== null ? mapSortLabel("rank") : undefined
                }
                addedAt={addedOnList(
                  list.ranks,
                  mapUI.selectedPlace.id,
                  searchParams.list,
                )}
              />
            )
          : null}
      </div>

      {/* F-12: on a phone every way onto a place — a list row, a pin, a
          `?placeId=` deep link, a place just added — opens the one card. */}
      {/* Kept from md up, with no card: its Add to a list may be open (R-253). */}
      <PlaceQuickLook
        places={phoneLook?.places ?? list.places}
        origin={origin}
        index={phoneLook?.index ?? 0}
        open={phoneLook !== null}
        onOpenChange={(open) => {
          if (open) return;
          setPeekId(null);
          if (mapUI.isDrawerOpen) handleCloseDrawer();
        }}
        onIndexChange={(index) => {
          // Stepping off a deep-linked place is the list's pager now.
          if (mapUI.isDrawerOpen) handleCloseDrawer();
          setPeek(index);
        }}
        hrefFor={placeHref}
        // H-29: the card's rank is the rank on the list the map came from.
        fromListId={searchParams.list}
        onRankChanged={rereadMap}
        onListOpenChange={setCardListOpen}
      />
    </div>
  );
}
