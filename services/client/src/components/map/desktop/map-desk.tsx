"use client";

import {
  createContext,
  type ReactNode,
  useCallback,
  useContext,
  useMemo,
  useRef,
  useState,
} from "react";
import { notify } from "@/components/app/notify";
import type { Band } from "@/components/app/parts/Rank";
import { feedback } from "@/lib/feedback";
import { sortPlaces } from "../core/map-places";
import { readDeskReturn } from "../state/map-return";
import type { PlaceResult, UserLocation } from "../types";

/** The panel's two views (Map-desktop `places`, `table`; T). */
export type MapView = "list" | "table";

/**
 * The panel's orders (Map-desktop `sort-open`): Nearest, By rank, Name,
 * Recently added (F-189: by `MapPlaceRank.addedAt`).
 */
export type MapSort = "nearest" | "rank" | "name" | "added";

/** A plan stops at ten: the most waypoints a maps app takes (L28). */
export const MAX_PICKS = 10;

/**
 * The desktop map's shared state (DSB-24, MC-sel's map half): what the panel,
 * the pins and the pane agree on. The panel's rows and mapb's pins both read
 * and write it: hovering a row lights its pin and the reverse; X or ⌘-click
 * on a row or a pin picks a place for a plan; the pane reads its "3 of 14"
 * from the panel's order.
 *
 * - `picks` keep the order they were picked in (a plan's stop order, L28),
 *   at most {@link MAX_PICKS}; `togglePick` refuses an eleventh (false).
 * - `order` is the panel's rows as drawn (after sort and chips), published
 *   by the panel.
 */
export type MapDesk = {
  view: MapView;
  setView: (view: MapView) => void;
  sort: MapSort;
  setSort: (sort: MapSort) => void;
  hoveredId: string | null;
  setHovered: (id: string | null) => void;
  picks: readonly string[];
  isPicked: (id: string) => boolean;
  /** Picks or unpicks `id`; false when it would be past {@link MAX_PICKS}. */
  togglePick: (id: string) => boolean;
  /** Drops every pick and returns what was dropped (for Undo). */
  clearPicks: () => readonly string[];
  /** Puts picks back (Undo of a Clear). */
  restorePicks: (ids: readonly string[]) => void;
  /**
   * Notes places the map has listed or shown, so a pick stays a stop (name,
   * position) after the map moves off it (Map-desktop `plan`).
   */
  remember: (places: readonly PlaceResult[]) => void;
  /** A place the map has noted, this visit or the one it came back to. */
  placeOf: (id: string) => PlaceResult | undefined;
  /** The picks asked for again: `found` as they are now, `gone` dropped. */
  settlePicks: (found: readonly PlaceResult[], gone: readonly string[]) => void;
  /** MAP-21: picking was started from Map options: every row shows its box. */
  pickMode: boolean;
  setPickMode: (on: boolean) => void;
  /** mapb's Plan panel is open over the picks (`plan`). */
  planOpen: boolean;
  setPlanOpen: (open: boolean) => void;
  order: readonly string[];
  setOrder: (ids: readonly string[]) => void;
  /**
   * The panel's J and K for the pane's Previous and Next discs, so the pane
   * steps in the order the panel draws; null while no panel is mounted.
   */
  stepper: MapStepper | null;
  setStepper: (stepper: MapStepper | null) => void;
  /**
   * F-245: the panel's list is a skeleton. The panel decides it (its
   * opening rule, F-180) and the map's "Loading places" chip reads it, so
   * the two never disagree.
   */
  listLoading: boolean;
  setListLoading: (loading: boolean) => void;
};

/** Steps the panel's selection (and the pane on it). */
export type MapStepper = {
  next: () => void;
  previous: () => void;
};

/** Places are being picked for a plan: rows show boxes, a pin's click picks. */
export const isPicking = (desk: Pick<MapDesk, "picks" | "pickMode">): boolean =>
  desk.picks.length > 0 || desk.pickMode;

/** What an eleventh pick hears, from a row (X) or a pin (⌘-click). */
export const PICK_REFUSED = `A plan holds ${MAX_PICKS} places`;

/**
 * DSB-24 (F-115): an eleventh pick is refused the same way from every
 * source: the one copy and the refusal's feel.
 */
export function refusePick(): void {
  feedback("refuse");
  notify(PICK_REFUSED);
}

/**
 * The order the panel can draw (F-117): Nearest needs a position, so
 * without one the rows read by name, and the sort says Name.
 */
export const sortFor = (sort: MapSort, located: boolean): MapSort =>
  sort === "nearest" && !located ? "name" : sort;

/** What the rows need of a rank to sort by it: its place and added date. */
type SortRank = {
  readonly rank: number;
  readonly band: Band | null;
  readonly addedAt?: string | null;
};

const addedTime = (rank: SortRank | undefined): number | null => {
  const at = rank?.addedAt ? Date.parse(rank.addedAt) : Number.NaN;
  return Number.isNaN(at) ? null : at;
};

/**
 * The panel's rows in `sort` (F-189). Recently added puts the newest place
 * on a list first; a place on no list (no added date) sorts last, nearest
 * first among themselves. The other orders are the map's own
 * (`sortPlaces`).
 */
export function sortMapRows(
  places: readonly PlaceResult[],
  sort: MapSort,
  origin: UserLocation | null,
  ranks: ReadonlyMap<string, SortRank>,
): PlaceResult[] {
  if (sort !== "added") return sortPlaces(places, sort, origin, ranks);
  const near = sortPlaces(places, "nearest", origin, ranks);
  const index = new Map(near.map((place, i) => [place.id, i]));
  return near.sort((a, b) => {
    const ta = addedTime(ranks.get(a.id));
    const tb = addedTime(ranks.get(b.id));
    if (ta === null || tb === null) {
      if (ta !== tb) return ta === null ? 1 : -1;
    } else if (ta !== tb) return tb - ta;
    return (index.get(a.id) ?? 0) - (index.get(b.id) ?? 0);
  });
}

/** The next picks after a toggle, or null when the toggle is refused. */
export function togglePickIn(
  picks: readonly string[],
  id: string,
): readonly string[] | null {
  if (picks.includes(id)) return picks.filter((pick) => pick !== id);
  if (picks.length >= MAX_PICKS) return null;
  return [...picks, id];
}

/** "3 of 14 in view": where `id` sits in the panel's order, 1-based. */
export function positionIn(
  order: readonly string[],
  id: string,
): { index: number; total: number } | null {
  const at = order.indexOf(id);
  return at === -1 ? null : { index: at + 1, total: order.length };
}

const sameIds = (a: readonly string[], b: readonly string[]) =>
  a.length === b.length && a.every((id, i) => id === b[i]);

/** What a map opens with: a test's own, or how this history entry left it. */
type DeskStart = Partial<
  Pick<MapDesk, "view" | "sort" | "picks" | "pickMode" | "planOpen"> & {
    /** The picks' own places, as they were kept. */
    places: readonly PlaceResult[];
  }
>;

function useDeskState(initial?: DeskStart) {
  const [view, setView] = useState<MapView>(initial?.view ?? "list");
  const [sort, setSort] = useState<MapSort>(initial?.sort ?? "nearest");
  const [hoveredId, setHovered] = useState<string | null>(null);
  const [picks, setPicks] = useState<readonly string[]>(initial?.picks ?? []);
  const picksRef = useRef(picks);
  picksRef.current = picks;
  const [planOpen, setPlanOpen] = useState(initial?.planOpen ?? false);
  const [pickMode, setPickMode] = useState(initial?.pickMode ?? false);
  const [order, setOrderState] = useState<readonly string[]>([]);
  const [stepper, setStepper] = useState<MapStepper | null>(null);
  const [listLoading, setListLoading] = useState(false);
  const [seen] = useState(
    () => new Map((initial?.places ?? []).map((place) => [place.id, place])),
  );
  const remember = useCallback(
    (places: readonly PlaceResult[]) => {
      for (const place of places) seen.set(place.id, place);
    },
    [seen],
  );
  const placeOf = useCallback((id: string) => seen.get(id), [seen]);
  const settlePicks = useCallback(
    (found: readonly PlaceResult[], gone: readonly string[]) => {
      for (const place of found)
        seen.set(place.id, {
          ...(seen.get(place.id) ?? place),
          name: place.name,
          location: place.location,
        });
      // A new array even with none gone: the plan reads its stops again.
      const kept = picksRef.current.filter((id) => !gone.includes(id));
      // Answers can come together, before the next render.
      picksRef.current = kept;
      setPicks(kept);
      if (kept.length === 0) setPlanOpen(false);
    },
    [seen],
  );

  const togglePick = useCallback((id: string) => {
    // Two pins can be picked before the next render.
    const next = togglePickIn(picksRef.current, id);
    if (next === null) return false;
    picksRef.current = next;
    setPicks(next);
    if (next.length === 0) setPlanOpen(false);
    return true;
  }, []);
  const clearPicks = useCallback(() => {
    const dropped = picks;
    setPicks([]);
    setPickMode(false);
    setPlanOpen(false);
    return dropped;
  }, [picks]);
  const restorePicks = useCallback(
    (ids: readonly string[]) => setPicks(ids.slice(0, MAX_PICKS)),
    [],
  );
  const setOrder = useCallback(
    (ids: readonly string[]) =>
      setOrderState((now) => (sameIds(now, ids) ? now : ids)),
    [],
  );

  return useMemo<MapDesk>(
    () => ({
      view,
      setView,
      sort,
      setSort,
      hoveredId,
      setHovered,
      picks,
      isPicked: (id) => picks.includes(id),
      togglePick,
      clearPicks,
      restorePicks,
      remember,
      placeOf,
      settlePicks,
      pickMode,
      setPickMode,
      planOpen,
      setPlanOpen,
      order,
      setOrder,
      stepper,
      setStepper,
      listLoading,
      setListLoading,
    }),
    [
      listLoading,
      view,
      sort,
      hoveredId,
      picks,
      togglePick,
      clearPicks,
      restorePicks,
      remember,
      placeOf,
      settlePicks,
      pickMode,
      planOpen,
      order,
      setOrder,
      stepper,
    ],
  );
}

const MapDeskContext = createContext<MapDesk | null>(null);

/**
 * Holds the desktop map's shared state for everything under it: the route
 * mounts it around the map (`app/(authenticated)/map/(canvas)/page.tsx`).
 */
export function MapDeskProvider({
  children,
  initial,
}: {
  children: ReactNode;
  initial?: DeskStart;
}) {
  // R-528: Back from a place's page finds the picks and the view it left.
  const [start] = useState(() => initial ?? readDeskReturn() ?? undefined);
  const desk = useDeskState(start);
  return (
    <MapDeskContext.Provider value={desk}>{children}</MapDeskContext.Provider>
  );
}

/**
 * The desktop map's shared state (see {@link MapDesk}). Without a
 * {@link MapDeskProvider} above it, each caller holds its own (a phone's
 * dock, a test).
 */
export function useMapDesk(): MapDesk {
  const shared = useContext(MapDeskContext);
  const local = useDeskState();
  return shared ?? local;
}
