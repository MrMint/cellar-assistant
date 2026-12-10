"use client";

import {
  createContext,
  type ReactNode,
  useCallback,
  useContext,
  useMemo,
  useState,
} from "react";
import { notify } from "@/components/app/notify";
import { feedback } from "@/lib/feedback";

/** The panel's two views (Map-desktop `places`, `table`; T). */
export type MapView = "list" | "table";

/**
 * The panel's orders (Map-desktop `sort-open`): Nearest, By rank, Name.
 * "Recently added" waits for an added date the API does not send yet
 * (H5C-mapa-1).
 */
export type MapSort = "nearest" | "rank" | "name";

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
};

/** Steps the panel's selection (and the pane on it). */
export type MapStepper = {
  next: () => void;
  previous: () => void;
};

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

function useDeskState(
  initial?: Partial<Pick<MapDesk, "view" | "sort" | "picks">>,
) {
  const [view, setView] = useState<MapView>(initial?.view ?? "list");
  const [sort, setSort] = useState<MapSort>(initial?.sort ?? "nearest");
  const [hoveredId, setHovered] = useState<string | null>(null);
  const [picks, setPicks] = useState<readonly string[]>(initial?.picks ?? []);
  const [planOpen, setPlanOpen] = useState(false);
  const [order, setOrderState] = useState<readonly string[]>([]);
  const [stepper, setStepper] = useState<MapStepper | null>(null);

  const togglePick = useCallback(
    (id: string) => {
      const next = togglePickIn(picks, id);
      if (next === null) return false;
      setPicks(next);
      if (next.length === 0) setPlanOpen(false);
      return true;
    },
    [picks],
  );
  const clearPicks = useCallback(() => {
    const dropped = picks;
    setPicks([]);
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
      planOpen,
      setPlanOpen,
      order,
      setOrder,
      stepper,
      setStepper,
    }),
    [
      view,
      sort,
      hoveredId,
      picks,
      togglePick,
      clearPicks,
      restorePicks,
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
  initial?: Partial<Pick<MapDesk, "view" | "sort" | "picks">>;
}) {
  const desk = useDeskState(initial);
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
