/**
 * MAP-13, R-528: the card and the sheet's height the person left the map at, so Back
 * from a place's page brings the same card over the same list. On a desk: the
 * picks, the plan, the view and how far down the list is.
 *
 * They belong to one history entry: the map marks its entry with an id
 * (`history.state`) and keeps what was open under that id for the tab. Back
 * lands on the marked entry; opening the map afresh makes a new one, which
 * matches nothing and opens as new.
 */
import type { DockDetent } from "../core/dock";
import type { MapSort, MapView } from "../desktop/map-desk";
import type { PlaceResult } from "../types";

export type MapReturn = {
  readonly peekId: string | null;
  readonly detent: DockDetent;
};

export const MAP_RETURN_KEY = "ca-map-return";
const ENTRY_KEY = "caMap";
const DETENTS: readonly string[] = ["peek", "rest", "full"];

const entryId = (): string | null => {
  const state: unknown = window.history.state;
  if (typeof state !== "object" || state === null) return null;
  const id = (state as Record<string, unknown>)[ENTRY_KEY];
  return typeof id === "string" ? id : null;
};

/** What `key` holds for this history entry, or null when it is a new one. */
function readKept(key: string): Record<string, unknown> | null {
  if (typeof window === "undefined") return null;
  const entry = entryId();
  if (entry === null) return null;
  try {
    const value: unknown = JSON.parse(
      window.sessionStorage.getItem(key) ?? "null",
    );
    if (typeof value !== "object" || value === null) return null;
    const v = value as Record<string, unknown>;
    return v.entry === entry ? v : null;
  } catch {
    return null;
  }
}

const markEntry = (entry: string): void =>
  window.history.replaceState(
    { ...(window.history.state as object | null), [ENTRY_KEY]: entry },
    "",
  );

/**
 * The entry's id, to put back after a write that drops it: nuqs replaces an
 * entry with no state (R-551). Call what it returns once the write is done.
 */
export function holdMapEntry(): () => void {
  const { pathname } = window.location;
  const entry = entryId();
  return () => {
    if (entry !== null && window.location.pathname === pathname)
      markEntry(entry);
  };
}

/** Keeps `value` under `key`, on this history entry (best effort). */
function writeKept(key: string, value: object): void {
  let entry = entryId();
  if (entry === null) {
    entry = `${Date.now()}-${Math.random()}`;
    markEntry(entry);
  }
  try {
    window.sessionStorage.setItem(key, JSON.stringify({ entry, ...value }));
  } catch {
    // A full or blocked storage keeps nothing; the map opens as new.
  }
}

/** What was open on this history entry, or null when it is a new one. */
export function readMapReturn(): MapReturn | null {
  const v = readKept(MAP_RETURN_KEY);
  if (v === null || !DETENTS.includes(String(v.detent))) return null;
  return {
    peekId: typeof v.peekId === "string" ? v.peekId : null,
    detent: v.detent as DockDetent,
  };
}

/** Keeps what is open, on this history entry. */
export function writeMapReturn(open: MapReturn): void {
  writeKept(MAP_RETURN_KEY, open);
}

/** The desktop map as the person left it (R-528). */
export type DeskReturn = {
  readonly picks: readonly string[];
  /** The picks' names and positions, for the plan (LB48). */
  readonly places: readonly PlaceResult[];
  readonly pickMode: boolean;
  readonly planOpen: boolean;
  readonly view: MapView;
  readonly sort: MapSort;
  /** How far down the panel's list was, in px. */
  readonly top: number;
};

export const DESK_RETURN_KEY = "ca-map-desk";
const VIEWS: readonly string[] = ["list", "table"];
const SORTS: readonly string[] = ["nearest", "rank", "name", "added"];

/** The part of a place a plan draws and hands on, kept whole or not at all. */
function keptPlace(value: unknown): PlaceResult[] {
  if (typeof value !== "object" || value === null) return [];
  const { id, name, primary_category, categories, location } =
    value as Partial<PlaceResult>;
  const [lng, lat] = location?.coordinates ?? [];
  if (
    typeof id !== "string" ||
    typeof name !== "string" ||
    typeof primary_category !== "string" ||
    typeof lng !== "number" ||
    typeof lat !== "number"
  )
    return [];
  return [
    {
      id,
      name,
      primary_category,
      categories: Array.isArray(categories) ? categories : [primary_category],
      location: { coordinates: [lng, lat] },
    },
  ];
}

/** How the desktop map was left on this history entry, or null. */
export function readDeskReturn(): DeskReturn | null {
  const v = readKept(DESK_RETURN_KEY);
  if (
    v === null ||
    !Array.isArray(v.picks) ||
    !VIEWS.includes(String(v.view)) ||
    !SORTS.includes(String(v.sort))
  )
    return null;
  return {
    picks: v.picks.filter((id): id is string => typeof id === "string"),
    places: Array.isArray(v.places) ? v.places.flatMap(keptPlace) : [],
    pickMode: v.pickMode === true,
    planOpen: v.planOpen === true,
    view: v.view as MapView,
    sort: v.sort as MapSort,
    top: typeof v.top === "number" && v.top > 0 ? v.top : 0,
  };
}

/** Keeps the desktop map as it stands, on this history entry. */
export function writeDeskReturn(desk: DeskReturn): void {
  writeKept(DESK_RETURN_KEY, {
    ...desk,
    places: desk.places.flatMap(keptPlace),
  });
}
