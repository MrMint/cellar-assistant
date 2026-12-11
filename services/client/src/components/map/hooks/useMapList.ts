"use client";

import { useSelector } from "@xstate/react";
import { useCallback, useMemo, useState } from "react";
import { useQuery } from "urql";
import { useOnline } from "@/components/app/overlays/OfflineStrip";
import type { Band } from "@/components/app/parts/Rank";
import { unwrapResult } from "@/lib/api/result";
import { type MapEntryNode, mapItemsFromBrowse } from "../adapter";
import {
  type FilterKind,
  kindCounts,
  listStatus,
  matchesKinds,
  type PlaceKind,
  placesInView,
} from "../core/map-places";
import {
  beyondView,
  type Edges,
  type OwnPoint,
  type TownChip,
  townChips,
} from "../core/own-places";
import { rankFromListId } from "../core/place-ranks";
import { tileFiltersFor } from "../maplibre/tile-view";
import {
  MAP_IN_VIEW_MAX_PAGES,
  MAP_IN_VIEW_PAGE_SIZE,
  MapInViewQuery,
} from "../queries";
import { useMapMachineActor } from "../state/MapMachineProvider";
import type { MapBounds, PlaceResult, UserLocation } from "../types";
import {
  type InViewPageState,
  joinInViewPages,
  nextInViewCursor,
} from "./in-view-pages";
import { useMapActions, useMapData, useMapFilters } from "./useMapMachine";
import { useMapSearchParams } from "./useMapSearchParams";
import {
  type MapListBar,
  useListBar,
  useListChip,
  useOwnPlaces,
} from "./useOwnPlaces";
import { type MapRank, usePlaceRanks } from "./usePlaceRanks";
import { useTierListFilter } from "./useTierListFilter";

export type MapList = {
  /** What the list shows, filtered, nearest first. */
  places: PlaceResult[];
  counts: Record<PlaceKind, number>;
  /**
   * Places the map draws folded into clusters in view (0 while searching):
   * counted, not listed (F-12, FR-6).
   */
  clustered: number;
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
  /** The viewer's rank per place, on the pins' rule (PLC-3, H5-24). */
  ranks: ReadonlyMap<string, MapRank>;
  /** The list a `/map?list=` link opened (PLC-20), else null. */
  listId: string | null;
  /** That list's top bar: name, who sees it, its size (PLC-20). */
  bar: MapListBar | null;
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
 * Searching: the search's results, in their own order. The kind chips filter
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
        minRating,
        visitStatuses,
        tierListIds: machineTierListIds,
      }),
    [selectedItemTypes, minRating, visitStatuses, machineTierListIds],
  );
  const inViewVariables = useMemo(
    () => ({
      bounds: bounds ?? NO_BOUNDS,
      categories: filters.categories ? [...filters.categories] : null,
      minRating: filters.minRating ?? null,
      tierListIds: filters.tierListIds ? [...filters.tierListIds] : null,
      visitStatus: visitStatusFor(filters.visitStatus),
      first: MAP_IN_VIEW_PAGE_SIZE,
    }),
    [bounds, filters],
  );
  // F-271: every page, not the first 100. Each page waits for the cursor the
  // page before it gave, for the same view (MAP_IN_VIEW_MAX_PAGES of them).
  const [inViewResult, refetchInView] = useQuery({
    query: MapInViewQuery,
    variables: { ...inViewVariables, after: null },
    pause: bounds === null || query !== "" || !viewReady,
  });
  const page2 = useInViewPage(inViewVariables, inViewResult, inViewResult);
  const page3 = useInViewPage(inViewVariables, page2, inViewResult);
  const page4 = useInViewPage(inViewVariables, page3, inViewResult);
  const page5 = useInViewPage(inViewVariables, page4, inViewResult);
  const inViewData = useMemo(
    () =>
      joinInViewPages(
        [inViewResult, page2, page3, page4, page5].slice(
          0,
          MAP_IN_VIEW_MAX_PAGES,
        ),
      ),
    [inViewResult, page2, page3, page4, page5],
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
  const retry = useCallback(() => {
    refreshPlaces();
    refetchInView({ requestPolicy: "network-only" });
  }, [refreshPlaces, refetchInView]);

  const base = useMemo(
    () =>
      // F-281: a search's hits wait for the opening view too, or they show
      // under "Beyond this view" and then regroup once the map lands.
      !viewReady
        ? []
        : query !== ""
          ? answered
            ? [...(semanticResults ?? [])]
            : []
          : placesInView(inView?.places ?? [], bounds, origin),
    [viewReady, query, answered, semanticResults, inView, bounds, origin],
  );
  const baseIds = useMemo(() => base.map((place) => place.id), [base]);
  const ranks = usePlaceRanks({
    placeIds: baseIds,
    // FR-16: the list the map was opened from, as the pins rank.
    fromListId: params.list ?? rankFromListId(params.tierLists),
    active: Boolean(userId),
  });

  const online = useOnline();
  const kinds = params.kinds;
  const bar = useListBar(params.list);
  const [bands, setBands] = useState<Band[]>([]);
  const places = useMemo(
    () =>
      base.filter(
        (place) =>
          matchesKinds(place, kinds) &&
          (bar === null ||
            bands.length === 0 ||
            bands.some((band) => ranks.get(place.id)?.band === band)),
      ),
    [base, kinds, bar, bands, ranks],
  );
  const counts = useMemo(() => kindCounts(base), [base]);
  // The places in view past the panel's page of rows: counted, not listed,
  // as the clusters on the map hold them.
  const clustered =
    query !== "" || inView === null
      ? 0
      : Math.max(0, inView.total - base.length);
  const filtered = kinds.length > 0 || (bar !== null && bands.length > 0);

  const towns = useMemo(
    () =>
      bounds === null
        ? []
        : townChips({
            points: own.points,
            view: bounds,
            kinds,
            onlyIds:
              query !== "" ? new Set(places.map((place) => place.id)) : null,
          }),
    [own.points, bounds, kinds, query, places],
  );

  const { setSearch: setSearchParam, setTierLists } = params;
  const clearSearch = useCallback(() => {
    setSearchParam("");
    setResetKey((key) => key + 1);
  }, [setSearchParam]);

  return {
    places,
    counts,
    clustered,
    // With a chip lit the rows are what is counted; else every place the
    // tiles draw in view.
    inView: filtered ? places.length : places.length + clustered,
    total: base.length + clustered,
    bounds,
    title: query !== "" ? "Places" : "In view",
    query,
    loading: status.loading || !viewReady,
    // F-146: offline, the offline strip says so; the pill is for load errors.
    failed: status.failed && online,
    retry,
    ranks,
    listId: params.list,
    bar,
    bands,
    setBands,
    kinds,
    setKinds: params.setKinds,
    mine: params.tierLists.length > 0,
    mineAvailable: allTierListIds.length > 0 || params.tierLists.length > 0,
    setMine: (on) => setTierLists(on ? allTierListIds : []),
    search: params.search,
    setSearch: setSearchParam,
    resetKey,
    clearSearch,
    globalSearch: params.globalSearch,
    setGlobalSearch: params.setGlobalSearch,
    listName: chip?.name ?? null,
    visited: visitedOnly(params.visitStatuses),
    clearVisited: () => params.setVisitStatuses([]),
    own,
    beyond,
    towns,
  };
}

type InViewVariables = {
  bounds: MapBounds;
  categories: string[] | null;
  minRating: number | null;
  tierListIds: string[] | null;
  visitStatus: "VISITED" | "UNVISITED" | null;
  first: number;
};

/** The page after `previous`, read once `previous` names its cursor. */
function useInViewPage(
  variables: InViewVariables,
  previous: InViewPageState,
  first: InViewPageState,
) {
  const after = nextInViewCursor(previous, first);
  const [result] = useQuery({
    query: MapInViewQuery,
    variables: { ...variables, after },
    pause: after === null,
  });
  return result;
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

/** Never fetched with: the query is paused until the map has bounds. */
const NO_BOUNDS: MapBounds = { north: 0, south: 0, east: 0, west: 0 };
