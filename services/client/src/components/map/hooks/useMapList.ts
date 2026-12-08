"use client";

import { useCallback, useMemo, useState } from "react";
import { useOnline } from "@/components/app/overlays/OfflineStrip";
import type { Band } from "@/components/app/parts/Rank";
import {
  clusteredInView,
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
import { type PlaceRank, rankFromListId } from "../core/place-ranks";
import type { MapBounds, PlaceResult, UserLocation } from "../types";
import { useMapActions, useMapData, useMapFilters } from "./useMapMachine";
import { useMapSearchParams } from "./useMapSearchParams";
import {
  type MapListBar,
  useListBar,
  useListChip,
  useOwnPlaces,
} from "./useOwnPlaces";
import { usePlaceRanks } from "./usePlaceRanks";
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
  /** The search as typed, trimmed, while a search is on; else "". */
  query: string;
  loading: boolean;
  /** The last places fetch failed (STATES-2): say so, never "no places". */
  failed: boolean;
  /** Fetch the places again (the error pill's Try again). */
  retry: () => void;
  /** The viewer's rank per place, on the pins' rule (PLC-3, H5-24). */
  ranks: ReadonlyMap<string, PlaceRank>;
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
export function useMapList({
  bounds,
  origin,
  userId,
}: {
  bounds: MapBounds | null;
  origin: UserLocation | null;
  userId: string;
}): MapList {
  const params = useMapSearchParams();
  const {
    mapItems,
    semanticResults,
    semanticResultsQuery,
    isLoading,
    placesError,
  } = useMapData();
  const { refreshPlaces } = useMapActions();
  const { isSemanticSearch, searchQuery } = useMapFilters();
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
  const status = listStatus({
    fetching: isLoading,
    query,
    answeredQuery: semanticResultsQuery,
    error: placesError,
  });

  const base = useMemo(
    () =>
      query !== ""
        ? answered
          ? [...(semanticResults ?? [])]
          : []
        : placesInView(mapItems, bounds, origin),
    [query, answered, semanticResults, mapItems, bounds, origin],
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
  // Clusters are drawn whatever the kind chips say, so they count either way.
  const clustered = useMemo(
    () => (query !== "" ? 0 : clusteredInView(mapItems, bounds)),
    [query, mapItems, bounds],
  );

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
    inView: places.length + clustered,
    total: base.length + clustered,
    title: query !== "" ? "Places" : "In view",
    query,
    loading: status.loading,
    // F-146: offline, the offline strip says so; the pill is for load errors.
    failed: status.failed && online,
    retry: refreshPlaces,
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
    own,
    beyond,
    towns,
  };
}
