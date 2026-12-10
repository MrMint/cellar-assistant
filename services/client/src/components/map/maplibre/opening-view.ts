/**
 * Where the map opens (O-6, W-13): fitted to your own places, located or
 * not (a list's link: to the list's places). With none, it opens on you, so
 * the first view is never an empty patch with your places off screen. A
 * place's link opens on the place (the deep link moves the map).
 */
export type OpeningView = "place" | "own" | "you";

export function openingView({
  placeLink,
  ownCount,
}: {
  placeLink: boolean;
  ownCount: number;
}): OpeningView {
  if (placeLink) return "place";
  return ownCount > 0 ? "own" : "you";
}

/**
 * Whether the flight to your location waits or stays off: until your places
 * are known (they decide the view) and whenever there are some, or a list's
 * link opened the map.
 */
export function holdLocationFlight({
  listLink,
  ownLoaded,
  ownCount,
}: {
  listLink: boolean;
  ownLoaded: boolean;
  ownCount: number;
}): boolean {
  return listLink || !ownLoaded || ownCount > 0;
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
