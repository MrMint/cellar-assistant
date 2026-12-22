/**
 * MAP-13: the card and the sheet's height the person left the map at, so Back
 * from a place's page brings the same card over the same list.
 *
 * They belong to one history entry: the map marks its entry with an id
 * (`history.state`) and keeps what was open under that id for the tab. Back
 * lands on the marked entry; opening the map afresh makes a new one, which
 * matches nothing and opens as new.
 */
import type { DockDetent } from "../core/dock";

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

/** What was open on this history entry, or null when it is a new one. */
export function readMapReturn(): MapReturn | null {
  if (typeof window === "undefined") return null;
  const entry = entryId();
  if (entry === null) return null;
  try {
    const value: unknown = JSON.parse(
      window.sessionStorage.getItem(MAP_RETURN_KEY) ?? "null",
    );
    if (typeof value !== "object" || value === null) return null;
    const v = value as Record<string, unknown>;
    if (v.entry !== entry || !DETENTS.includes(String(v.detent))) return null;
    return {
      peekId: typeof v.peekId === "string" ? v.peekId : null,
      detent: v.detent as DockDetent,
    };
  } catch {
    return null;
  }
}

/** Keeps what is open, on this history entry (best effort). */
export function writeMapReturn(open: MapReturn): void {
  let entry = entryId();
  if (entry === null) {
    entry = `${Date.now()}-${Math.random()}`;
    window.history.replaceState(
      { ...(window.history.state as object | null), [ENTRY_KEY]: entry },
      "",
    );
  }
  try {
    window.sessionStorage.setItem(
      MAP_RETURN_KEY,
      JSON.stringify({ entry, ...open }),
    );
  } catch {
    // A full or blocked storage keeps nothing; the map opens as new.
  }
}
