"use client";

import { MARKS_CLUSTER_MAX_ZOOM } from "@cellar-assistant/contracts/map-tiles";
import { useSelector } from "@xstate/react";
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import { useClient, useQuery } from "urql";
import { useOnline } from "@/components/app/overlays/OfflineStrip";
import type { Band } from "@/components/app/parts/Rank";
import { useReread } from "@/hooks/useReread";
import { unwrapResult } from "@/lib/api/result";
import { type MapEntryNode, mapItemsFromBrowse } from "../adapter";
import { IN_VIEW_COUNT_CAP, IN_VIEW_LIST_CAP } from "../core/in-view-count";
import {
  type FilterKind,
  kindCounts,
  listStatus,
  matchesKinds,
  orderHits,
  type PlaceKind,
  placesInView,
  sortPlaces,
} from "../core/map-places";
import {
  beyondView,
  type Edges,
  type OwnPoint,
  type TownChip,
  townChips,
} from "../core/own-places";
import { KIND_WORDS } from "../core/PlaceFilters";
import { rankFromListId } from "../core/place-ranks";
import { tileFiltersFor } from "../maplibre/tile-view";
import { MAP_IN_VIEW_PAGE_SIZE, MapInViewQuery } from "../queries";
import { useMapMachineActor } from "../state/MapMachineProvider";
import type { MapBounds, PlaceResult, UserLocation } from "../types";
import {
  InViewChain,
  type InViewChainState,
  type InViewPageState,
  inViewKey,
  joinInViewPages,
  nextInViewCursor,
} from "./in-view-pages";
import { useMapActions, useMapData, useMapFilters } from "./useMapMachine";
import { useMapSearchParams } from "./useMapSearchParams";
import {
  type MapListBar,
  MapListChipQuery,
  useListBar,
  useListChip,
  useListGone,
  useOwnPlaces,
} from "./useOwnPlaces";
import { type MapRank, usePlaceRanks } from "./usePlaceRanks";
import { useTierListFilter } from "./useTierListFilter";

export type MapList = {
  /** What the list shows, filtered, nearest first. */
  places: PlaceResult[];
  /** C2-9: the places in a small box, with the map's filters (a tapped dot's). */
  placesIn: (box: MapBounds) => Promise<PlaceResult[]>;
  counts: Record<PlaceKind, number>;
  /**
   * Places the map draws folded into clusters in view (0 while searching):
   * counted, not listed (F-12, FR-6).
   */
  clustered: number;
  /** W2-P3: the map is past `MARKS_CLUSTER_MAX_ZOOM`, so it draws no clusters (L17). */
  pointsOnly: boolean;
  /** W2-P4: In view's box and filters as text; null while it waits or searches. */
  viewKey: string | null;
  /** What "In view" says: the listed places plus the clustered ones. */
  inView: number;
  /** Every place before the kind chips, clustered ones included. */
  total: number;
  title: string;
  /** The map's bounds the list is for (search groups split on them). */
  bounds: MapBounds | null;
  /** The search as typed, trimmed, while a search is on; else "". */
  query: string;
  loading: boolean;
  /** The last places fetch failed (STATES-2): say so, never "no places". */
  failed: boolean;
  /** Fetch the places again (the error pill's Try again). */
  retry: () => void;
  /**
   * FR-3: read the next "In view" page. The list calls it when it is open
   * and scrolled near its end; nothing else loads a page past the first.
   */
  loadMore?: () => void;
  /** A later "In view" page is in flight. */
  loadingMore?: boolean;
  /** The server names a page past the rows held. */
  hasMore?: boolean;
  /** The viewer's rank per place, on the pins' rule (PLC-3, H5-24). */
  ranks: ReadonlyMap<string, MapRank>;
  /** The list a `/map?list=` link opened (PLC-20), else null. */
  listId: string | null;
  /** That list's top bar: name, who sees it, its size (PLC-20). */
  bar: MapListBar | null;
  /** VL-7: read the list's name again, after it failed. */
  retryBar?: () => void;
  /** VB-8: that list is missing, or not this person's to see. */
  gone?: boolean;
  /** A list's map: the band chips lit (none lit is every band). */
  bands: Band[];
  setBands: (bands: Band[]) => void;
  kinds: FilterKind[];
  setKinds: (kinds: FilterKind[]) => void;
  mine: boolean;
  mineAvailable: boolean;
  setMine: (on: boolean) => void;
  search: string;
  setSearch: (value: string) => void;
  /** Bumped when something outside the field empties the search. */
  resetKey: number;
  clearSearch: () => void;
  globalSearch: boolean;
  setGlobalSearch: (global: boolean) => void;
  /** F-191: the list a `/map?list=` link opened, named; else null. */
  listName: string | null;
  /**
   * F-77 (FR-11): the map shows only places you've been (`?visitStatuses=
   * visited`, Me's places link). The filter row lights a Visited chip.
   * Optional so a list built by hand (tests, fixtures) reads as no filter.
   */
  visited?: boolean;
  clearVisited?: () => void;
  /** MAP-1: the filters a search is limited by, as words; empty for none. */
  searchFilters?: readonly string[];
  clearFilters?: () => void;
  /** MAP-14: no connection: the rows are the last ones loaded. */
  offline?: boolean;
  /** Your places (the list's, on a list link) wherever they are (F-33). */
  own: { points: OwnPoint[]; loaded: boolean };
  /** Yours outside the view, and past which edge (F-33, F-34). */
  beyond: { total: number; edges: Edges; points: OwnPoint[] };
  /**
   * H5-156: the town chips, yours beyond the view by town, nearest first,
   * following the kind chips and, while searching, the search's hits.
   */
  towns: TownChip[];
};

/**
 * The map's list (Map board "In view" and search results; desktop/Places):
 * what the dock, the desktop column, the quick look and the pins agree on.
 * In view: the places inside the map's bounds, nearest the viewer first,
 * counted with the places the map folds into clusters there, so the count
 * agrees with the pins (FR-6).
 * Searching: the search's results, the named ones first, then nearest
 * (`orderHits`). The kind chips filter
 * both on the client and live in the URL (`kinds`); "Mine" is the owner's
 * place lists (`tierLists`, or a list's `/map?list=<id>` link, L40).
 */
/**
 * F-77: the visit filter the map applies is "visited" alone (`tileFiltersFor`
 * reads one status; both is no filter), so that is when the chip is lit.
 */
export const visitedOnly = (statuses: readonly string[]): boolean =>
  statuses.length === 1 && statuses[0] === "visited";

export function useMapList({
  bounds,
  origin,
  userId,
  viewReady = true,
}: {
  bounds: MapBounds | null;
  origin: UserLocation | null;
  userId: string;
  /**
   * F-281: the view is the opening one (the fit to your places landed).
   * Until then the list asks nothing and stays loading, so it never shows
   * the start view's few places, or every hit "Beyond this view".
   */
  viewReady?: boolean;
}): MapList {
  const params = useMapSearchParams();
  const { semanticResults, semanticResultsQuery, isLoading, placesError } =
    useMapData();
  const { refreshPlaces } = useMapActions();
  const {
    isSemanticSearch,
    searchQuery,
    selectedItemTypes,
    minRating,
    visitStatuses,
  } = useMapFilters();
  const machineTierListIds = useSelector(
    useMapMachineActor(),
    (state) => state.context.tierListIds,
  );
  const pointsOnly = useSelector(
    useMapMachineActor(),
    (state) => Math.floor(state.context.currentZoom) > MARKS_CLUSTER_MAX_ZOOM,
  );
  const { allTierListIds, loading: listsLoading } = useTierListFilter(
    params.tierLists,
    userId,
  );
  const chip = useListChip(params.list);
  // On a list link, the list's places; else every place list of yours.
  const ownListIds = params.list !== null ? params.tierLists : allTierListIds;
  const ownPlaces = useOwnPlaces(ownListIds);
  // H5-14: a viewer with no place lists has nothing to wait for.
  const own = useMemo(
    () =>
      ownPlaces.loaded || listsLoading || ownListIds.length > 0
        ? ownPlaces
        : { ...ownPlaces, loaded: true },
    [ownPlaces, listsLoading, ownListIds.length],
  );
  const beyond = useMemo(
    () =>
      bounds === null
        ? { total: 0, edges: { left: 0, right: 0, up: 0, down: 0 }, points: [] }
        : beyondView(own.points, bounds),
    [own.points, bounds],
  );
  const [resetKey, setResetKey] = useState(0);

  const query = isSemanticSearch ? searchQuery.trim() : "";
  const answered =
    query !== "" && (semanticResultsQuery ?? "").trim() === query;

  // H5C-mapbe-1 (DSB-3, DSB-20): "In view" is `mapInView`, with the filters
  // the tiles get, so its count is what the pins and clusters hold.
  const filters = useMemo(
    () =>
      tileFiltersFor({
        itemTypes: selectedItemTypes,
        // F-18 (FR-5): the kind chips, as the tiles get them, so In view
        // counts and lists what the filtered pins and clusters hold.
        kinds: params.kinds,
        minRating,
        visitStatuses,
        tierListIds: machineTierListIds,
      }),
    [
      selectedItemTypes,
      params.kinds,
      minRating,
      visitStatuses,
      machineTierListIds,
    ],
  );
  const inViewVariables = useMemo(
    () => inViewVariablesFor(bounds, filters),
    [bounds, filters],
  );
  // FR-3 (mapperf fix): page 1 when the map settles; every later page only
  // when the list asks (`loadMore`, open and scrolled near its end).
  const inViewPaused = bounds === null || query !== "" || !viewReady;
  const [inViewResult] = useQuery({
    query: MapInViewQuery,
    variables: { ...inViewVariables, after: null },
    pause: inViewPaused,
  });
  const rereadInView = useReread(MapInViewQuery, {
    ...inViewVariables,
    after: null,
  });
  const more = useInViewMore(inViewVariables, inViewResult, inViewPaused);
  // C2-9: the places in a small box (a tapped dot's), with the map's filters,
  // for a dot In view's rows do not hold (more than a page in view).
  const client = useClient();
  const placesIn = useCallback(
    async (box: MapBounds): Promise<PlaceResult[]> => {
      // The first answer only, as In view's later pages read it (F-188).
      const result = await new Promise<InViewPageState>((resolve) => {
        const subscription = client
          .query(MapInViewQuery, {
            ...inViewVariablesFor(box, filters),
            first: DOT_LOOKUP_PAGE,
            after: null,
          })
          .subscribe((answer) => {
            queueMicrotask(() => subscription.unsubscribe());
            resolve(answer);
          });
      });
      return (
        inViewFrom(result?.data?.mapInView, {
          bounds: box,
          itemTypes: selectedItemTypes,
          minRating,
          visitStatuses,
        })?.places ?? []
      );
    },
    [client, filters, selectedItemTypes, minRating, visitStatuses],
  );
  const inViewData = useMemo(
    () => joinInViewPages([inViewResult, ...more.pages]),
    [inViewResult, more.pages],
  );
  const inView = useMemo(
    () =>
      inViewFrom(inViewData, {
        bounds: bounds ?? NO_BOUNDS,
        itemTypes: selectedItemTypes,
        minRating,
        visitStatuses,
      }),
    [inViewData, bounds, selectedItemTypes, minRating, visitStatuses],
  );
  const inViewError =
    inViewResult.error !== undefined || inView?.failed === true
      ? "failed"
      : null;
  const status =
    query !== ""
      ? listStatus({
          fetching: isLoading,
          query,
          answeredQuery: semanticResultsQuery,
          error: placesError,
        })
      : listStatus({
          // Loading only until the first answer: a refetch on a pan keeps
          // the rows (no count while nothing has come, DSB-15).
          fetching: inViewResult.fetching && inView === null,
          query,
          answeredQuery: null,
          error: inViewResult.fetching ? null : inViewError,
        });

  const base = useMemo(
    () =>
      // F-281: a search's hits wait for the opening view too, or they show
      // under "Beyond this view" and then regroup once the map lands.
      !viewReady
        ? []
        : query !== ""
          ? answered
            ? orderHits(semanticResults ?? [], origin, query)
            : []
          : placesInView(
              inView?.places ?? [],
              // W2-D4: the box asked for, so a world view keeps every row.
              bounds === null ? null : worldBox(bounds),
              origin,
            ),
    [viewReady, query, answered, semanticResults, inView, bounds, origin],
  );
  const baseIds = useMemo(() => base.map((place) => place.id), [base]);
  const { ranks, refetch: refetchRanks } = usePlaceRanks({
    placeIds: baseIds,
    // FR-16: the list the map was opened from, as the pins rank.
    fromListId: params.list ?? rankFromListId(params.tierLists),
    active: Boolean(userId),
  });
  const retry = useCallback(() => {
    refreshPlaces();
    if (!inViewPaused) void rereadInView();
    refetchRanks();
  }, [refreshPlaces, inViewPaused, rereadInView, refetchRanks]);

  const online = useOnline();
  const kinds = params.kinds;
  const bar = useListBar(params.list);
  const rereadBar = useReread(MapListChipQuery, { id: params.list ?? "" });
  const gone = useListGone(params.list);
  const [bands, setBands] = useState<Band[]>([]);
  const loaded = useMemo(
    () =>
      listedRows({
        base,
        kinds,
        bands,
        ranks,
        ofList: bar !== null,
        searching: query !== "",
        origin,
      }),
    [base, kinds, bar, bands, ranks, query, origin],
  );
  // MAP-14: offline a view's read fails; the last rows stay, never "No
  // places in view" under the pins they are.
  const lastLoaded = useRef<PlaceResult[]>([]);
  if (online && query === "" && !status.loading && !status.failed) {
    lastLoaded.current = loaded;
  }
  const places = rowsShown({
    loaded,
    last: lastLoaded.current,
    kinds,
    offline: !online && query === "",
  });
  const counts = useMemo(() => kindCounts(base), [base]);
  const { clustered, inView: inViewCount } = inViewCounts({
    total: query !== "" ? null : (inView?.total ?? null),
    held: base.length,
    shown: places.length,
    bandsFiltered: bar !== null && bands.length > 0,
  });
  const towns = useMemo(
    () =>
      bounds === null
        ? []
        : townChips({
            points: own.points,
            view: bounds,
            kinds,
            ofList: params.list !== null,
            onlyIds:
              query !== "" ? new Set(places.map((place) => place.id)) : null,
          }),
    [own.points, bounds, kinds, params.list, query, places],
  );

  const { setSearch: setSearchParam, setTierLists } = params;
  const clearSearch = useCallback(() => {
    void setSearchParam("");
    setResetKey((key) => key + 1);
  }, [setSearchParam]);

  const mine = params.tierLists.length > 0;
  const visited = visitedOnly(params.visitStatuses);

  return {
    places,
    placesIn,
    counts,
    clustered,
    pointsOnly,
    viewKey: inViewPaused ? null : inViewKey(inViewVariables),
    inView: inViewCount,
    total: base.length + clustered,
    bounds,
    title: query !== "" ? "Places" : "In view",
    query,
    loading: status.loading || !viewReady,
    // F-146: offline, the offline strip says so; the pill is for load errors.
    failed: status.failed && online,
    retry,
    loadMore: query === "" ? more.loadMore : undefined,
    loadingMore: query === "" && more.loading,
    // W2-D3 (FR-3): the list holds at most IN_VIEW_LIST_CAP rows; past them
    // its foot counts the rest ("more than"), and no later page is read.
    hasMore: query === "" && listReadsOn(more.hasMore, base.length),
    ranks,
    listId: params.list,
    bar,
    gone,
    bands,
    setBands,
    kinds,
    setKinds: (value) => void params.setKinds(value),
    mine,
    mineAvailable: allTierListIds.length > 0 || params.tierLists.length > 0,
    setMine: (on) => void setTierLists(on ? allTierListIds : []),
    search: params.search,
    setSearch: (value) => void setSearchParam(value),
    resetKey,
    clearSearch,
    globalSearch: params.globalSearch,
    setGlobalSearch: (value) => void params.setGlobalSearch(value),
    listName: chip?.name ?? null,
    retryBar: () => void rereadBar(),
    visited,
    searchFilters: [
      ...(visited ? ["Visited"] : []),
      ...(mine && params.list === null ? ["Mine"] : []),
      ...kinds.map((kind) => KIND_WORDS[kind]),
    ],
    clearFilters: () => {
      if (visited) void params.setVisitStatuses([]);
      if (mine && params.list === null) void setTierLists([]);
      if (kinds.length > 0) void params.setKinds([]);
    },
    offline: !online,
    clearVisited: () => void params.setVisitStatuses([]),
    own,
    beyond,
    towns,
  };
}

/**
 * The rows a map lists: what the kind and band chips leave. A list's map
 * reads as the list does, by rank (VQ-15); any other, and a search, keep the
 * order given.
 */
export function listedRows({
  base,
  kinds,
  bands,
  ranks,
  ofList,
  searching,
  origin,
}: {
  base: readonly PlaceResult[];
  kinds: Parameters<typeof matchesKinds>[1];
  bands: readonly Band[];
  ranks: ReadonlyMap<string, MapRank>;
  ofList: boolean;
  searching: boolean;
  origin: UserLocation | null;
}): PlaceResult[] {
  const rows = base.filter(
    (place) =>
      matchesKinds(place, kinds) &&
      (!ofList ||
        bands.length === 0 ||
        bands.some((band) => ranks.get(place.id)?.band === band)),
  );
  return ofList && !searching ? sortPlaces(rows, "rank", origin, ranks) : rows;
}

/** MAP-14: the rows to list: offline, the last loaded when they hold more. */
export function rowsShown({
  loaded,
  last,
  kinds,
  offline,
}: {
  loaded: PlaceResult[];
  last: PlaceResult[];
  /** The kind chips, which still narrow the kept rows. */
  kinds: readonly FilterKind[];
  offline: boolean;
}): PlaceResult[] {
  if (!offline) return loaded;
  const kept = last.filter((place) => matchesKinds(place, kinds));
  return kept.length > loaded.length ? kept : loaded;
}

type InViewVariables = {
  bounds: MapBounds;
  categories: string[] | null;
  minRating: number | null;
  tierListIds: string[] | null;
  visitStatus: "VISITED" | "UNVISITED" | null;
  first: number;
};

const NO_MORE: InViewChainState = { pages: [], loading: false, hasMore: false };

/**
 * The "In view" pages after the first, read on demand (`InViewChain`). Each
 * page goes through the urql client, so graphcache keeps it (F-188); a new
 * view, a pause or unmounting aborts the old chain's requests.
 */
function useInViewMore(
  variables: InViewVariables,
  first: InViewPageState,
  paused: boolean,
): InViewChainState & { loadMore: () => void } {
  const client = useClient();
  const [chain] = useState(
    () =>
      new InViewChain<InViewVariables>(
        (view, after, signal) =>
          new Promise<InViewPageState>((resolve, reject) => {
            const subscription = client
              .query(MapInViewQuery, { ...view, after })
              .subscribe((result) => {
                // A cache answer can come before `subscribe` returns.
                queueMicrotask(() => subscription.unsubscribe());
                resolve(result);
              });
            // Tearing the operation down aborts its fetch (urql's fetch
            // exchange), so the old box's request stops on the wire.
            signal.addEventListener("abort", () => {
              subscription.unsubscribe();
              reject(new DOMException("Aborted", "AbortError"));
            });
          }),
      ),
  );
  const key = paused ? null : inViewKey(variables);
  const firstCursor = paused ? null : nextInViewCursor(first, first, variables);
  useEffect(() => {
    chain.reset(key, firstCursor, variables);
  }, [chain, key, firstCursor, variables]);
  useEffect(() => () => chain.abort(), [chain]);
  const state = useSyncExternalStore(
    chain.subscribe,
    () => chain.current,
    () => NO_MORE,
  );
  const loadMore = useCallback(() => chain.loadMore(), [chain]);
  return { ...state, loadMore };
}

const visitStatusFor = (
  status: "visited" | "unvisited" | null | undefined,
): "VISITED" | "UNVISITED" | null =>
  status === "visited"
    ? "VISITED"
    : status === "unvisited"
      ? "UNVISITED"
      : null;

/**
 * `mapInView`'s answer as the list's places and the total in view; null
 * before any answer. A typed error (`ActorErrorFields`) is `failed`.
 */
export function inViewFrom(
  result: Parameters<typeof unwrapResult>[0] | undefined,
  filters: Parameters<typeof mapItemsFromBrowse>[1],
): { places: PlaceResult[]; total: number; failed: boolean } | null {
  if (result === undefined || result === null) return null;
  const unwrapped = unwrapResult(result, "MapInViewConnection");
  if (!unwrapped.ok) return { places: [], total: 0, failed: true };
  const data = unwrapped.data as {
    totalCount?: number | null;
    edges: readonly { node: MapEntryNode }[];
  };
  const places = mapItemsFromBrowse(
    data.edges.map((edge) => edge.node),
    filters,
  ).filter((item): item is PlaceResult => !("is_cluster" in item));
  return {
    places,
    total: Math.max(data.totalCount ?? places.length, places.length),
    failed: false,
  };
}

/** W2-D3 (FR-3): a later page is read only under `IN_VIEW_LIST_CAP` rows. */
export const listReadsOn = (serverHasMore: boolean, held: number): boolean =>
  serverHasMore && held < IN_VIEW_LIST_CAP;

/**
 * What "In view" counts, from the server's total for the box and the rows.
 * The kind chips filter on the server (`kinds`, FR-5), so with a chip lit
 * `total` is already the chip's count, and the places not yet listed are
 * counted as without one (W2-D1: counting only the rows loaded read "100"
 * for 767 coffee places in view). Only the band chips of a list's map filter
 * on the client, and then the rows held are what is counted.
 * Past the cap the total is a lower bound (10,001 is "more than 10,000"):
 * keep the shown rows plus `clustered` past the cap, so the list's head and
 * foot say "more than" (C-1) and never an exact remainder.
 */
export function inViewCounts({
  total,
  held,
  shown,
  bandsFiltered,
}: {
  /** The server's count for the box; null while searching or unanswered. */
  total: number | null;
  /** The rows the pages hold. */
  held: number;
  /** The rows the list shows, after the client's own filters. */
  shown: number;
  bandsFiltered: boolean;
}): { clustered: number; inView: number } {
  if (total === null) return { clustered: 0, inView: shown };
  const clustered =
    total > IN_VIEW_COUNT_CAP
      ? Math.max(0, total - shown)
      : Math.max(0, total - held);
  return { clustered, inView: bandsFiltered ? shown : shown + clustered };
}

/** How many places a tapped dot's box asks for (C2-9). */
export const DOT_LOOKUP_PAGE = 20;

/**
 * W2-D4: the map's bounds as `mapInView` takes them, inside WGS-84. Zoomed
 * out past one world (a list's opening view at z0.97 on a desktop) MapLibre's
 * bounds run past ±180°, which the actor refuses (`ValidationError`), so In
 * view read "Couldn't load places" and Try again sent the same box. A box
 * wider than the world asks for all of it; a box panned a world over comes
 * back to [-180, 180] by its centre; a box over the antimeridian keeps the
 * side its centre is on.
 */
export function worldBox(bounds: MapBounds): MapBounds {
  const south = Math.max(-90, Math.min(90, bounds.south));
  const north = Math.max(-90, Math.min(90, bounds.north));
  if (bounds.east - bounds.west >= 360) {
    return { west: -180, east: 180, south, north };
  }
  const centre = (bounds.west + bounds.east) / 2;
  const shift = 360 * Math.floor((centre + 180) / 360);
  return {
    west: Math.max(-180, bounds.west - shift),
    east: Math.min(180, bounds.east - shift),
    south,
    north,
  };
}

/** Never fetched with: the query is paused until the map has bounds. */
const NO_BOUNDS: MapBounds = { north: 0, south: 0, east: 0, west: 0 };

/**
 * In view's first-page variables: the tiles' filters for the box, the kind
 * chips as `kinds` (F-30, FR-8), so its count is the chip-filtered map's.
 */
export function inViewVariablesFor(
  bounds: MapBounds | null,
  filters: ReturnType<typeof tileFiltersFor>,
) {
  return {
    bounds: bounds === null ? NO_BOUNDS : worldBox(bounds),
    categories: filters.categories ? [...filters.categories] : null,
    kinds: filters.kinds ? [...filters.kinds] : null,
    minRating: filters.minRating ?? null,
    tierListIds: filters.tierListIds ? [...filters.tierListIds] : null,
    visitStatus: visitStatusFor(filters.visitStatus),
    first: MAP_IN_VIEW_PAGE_SIZE,
  };
}
