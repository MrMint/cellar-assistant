/**
 * FR-19 / F-229: where "Go to my location" (and the first fix of the
 * person's position) takes the map. The Map-desktop boards frame a
 * neighbourhood around the person, about two dozen places; street zoom
 * (15–16) left about five, and the list of what is in view with them.
 */
export const LOCATE_ZOOM = 14;

export type LocateTarget = { latitude: number; longitude: number };

/** The camera a locate move ends at: centred on the person, neighbourhood zoom
 * (or the wider one that holds your nearest places, `nearestZoom`). */
export function locateCamera(
  { latitude, longitude }: LocateTarget,
  zoom: number = LOCATE_ZOOM,
  duration = 600,
): { center: [number, number]; zoom: number; duration: number } {
  return { center: [longitude, latitude], zoom, duration };
}
