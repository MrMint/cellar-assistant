import type { PlaceResult } from "../types";

/**
 * F-188, F-278: the last places the panel listed online, for this page's
 * life. Offline, the panel lists them under the offline line. It lives
 * outside the panel because going Home and back can mount the map route
 * again (its Activity is not always kept), and offline the fresh mount sits
 * on its narrow first view, whose cached answer is a place or two.
 *
 * Keyed by the list a `/map?list=` link shows, so one list's places never
 * stand in for another's. A full load starts it empty.
 */
let kept: Kept | null = null;

type Kept = {
  key: string;
  places: readonly PlaceResult[];
  /** R-476: how many were in view, which can be more than were listed. */
  count: number;
};

const NONE = { places: [], count: 0 } as const satisfies Omit<Kept, "key">;

export function keepPlaces(
  key: string,
  places: readonly PlaceResult[],
  count: number,
) {
  if (places.length === 0) return;
  if (kept?.key === key && kept.places === places && kept.count === count) {
    return;
  }
  kept = { key, places, count };
}

export function keptPlaces(key: string): Omit<Kept, "key"> {
  return kept?.key === key ? kept : NONE;
}

/** Nothing kept (tests). */
export function forgetKeptPlaces() {
  kept = null;
}
