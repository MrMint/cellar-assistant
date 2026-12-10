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
let kept: { key: string; places: readonly PlaceResult[] } | null = null;

export function keepPlaces(key: string, places: readonly PlaceResult[]) {
  if (places.length === 0) return;
  if (kept?.key === key && kept.places === places) return;
  kept = { key, places };
}

export function keptPlaces(key: string): readonly PlaceResult[] {
  return kept?.key === key ? kept.places : [];
}

/** Nothing kept (tests). */
export function forgetKeptPlaces() {
  kept = null;
}
