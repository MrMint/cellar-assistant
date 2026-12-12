/**
 * Where the map opens (O-6, W-13, L22). Located (a fix, or the cached one),
 * it opens on you: your places elsewhere are a tap away (Mine, the edge
 * counts), and fitting them all pulled a phone out to a country or the
 * world. Not located, it opens fitted to your places, so the first view is
 * never an empty patch; with none, on you or the fallback. A list's link
 * opens fitted to the list's places, and a place's link on the place (the
 * deep link moves the map).
 */
export type OpeningView = "place" | "own" | "you";

export function openingView({
  placeLink,
  listLink,
  located,
  ownCount,
}: {
  placeLink: boolean;
  listLink: boolean;
  located: boolean;
  ownCount: number;
}): OpeningView {
  if (placeLink) return "place";
  if (located && !listLink) return "you";
  return ownCount > 0 ? "own" : "you";
}

/**
 * Whether the flight to your location waits or stays off. A list's link
 * never flies to you. Located (L22), it never waits: the map opens on you.
 * Not located yet, it waits until your places are known (they decide the
 * view) and stays off whenever there are some.
 */
export function holdLocationFlight({
  listLink,
  located,
  ownLoaded,
  ownCount,
}: {
  listLink: boolean;
  located: boolean;
  ownLoaded: boolean;
  ownCount: number;
}): boolean {
  if (listLink) return true;
  if (located) return false;
  return !ownLoaded || ownCount > 0;
}

/**
 * How long the map waits for your places before it flies to you anyway:
 * with no place lists, "your places" never arrive.
 */
export const OWN_PLACES_WAIT_MS = 2500;

/**
 * F-281: where the opening fit is, as the list waits on it. `deciding`:
 * your places are not known yet; `flying`: the fit is under way; `landed`:
 * the fit's move ended, while the map reported `from` (the view before
 * it, since a view is reported only after the map rests); `done`: no fit
 * (a place link, no places of yours) or the wait for it ran out.
 */
export type OpeningFit =
  | { readonly kind: "deciding" }
  | { readonly kind: "flying" }
  | { readonly kind: "landed"; readonly from: unknown }
  | { readonly kind: "done" };

/**
 * F-281: the list asks for the view only once it is the opening one, so
 * its first answer is the fitted view's (never "In view 2" for the narrow
 * start view, then 133): a view reported after the fit landed, or any view
 * once there is no fit to wait for.
 */
export function listViewReady(fit: OpeningFit, bounds: unknown): boolean {
  if (bounds === undefined || bounds === null) return false;
  if (fit.kind === "done") return true;
  return fit.kind === "landed" && bounds !== fit.from;
}

/** F-281: how long the list waits for the fit's move to end, at most. */
export const OPENING_FIT_WAIT_MS = 2000;
