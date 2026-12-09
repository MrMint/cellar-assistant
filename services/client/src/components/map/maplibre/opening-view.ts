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
