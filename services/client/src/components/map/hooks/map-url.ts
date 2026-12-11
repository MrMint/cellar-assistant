import { createParser } from "nuqs";
import { FILTER_KINDS, type FilterKind } from "../core/map-places";

/**
 * H5-91 (F-65's root): a yes/no URL flag such as `?add=1`. The doors write
 * "1" (create-place's redirect, the boards' routes); nuqs' `parseAsBoolean`
 * reads only "true", so "1" opened nothing. Both spellings read as yes, "0"
 * and "false" as no, anything else as absent. It writes "1".
 */
export const parseAsFlag = createParser<boolean>({
  parse: (raw) => {
    if (raw === "1" || raw === "true") return true;
    if (raw === "0" || raw === "false") return false;
    return null;
  },
  serialize: (on) => (on ? "1" : "0"),
});

/**
 * The map's URL, read (L40). A tier list links to its places on the map as
 * `/map?list=<id>`; the map's own filter writes `tierLists=a,b`. Both land
 * in the same `tierListIds`, the list once, after any already chosen.
 */
export function tierListIdsFromUrl({
  list,
  tierLists,
}: {
  list: string | null;
  tierLists: readonly string[];
}): string[] {
  const ids = [...tierLists];
  const linked = list?.trim();
  if (linked && !ids.includes(linked)) ids.push(linked);
  return ids;
}

/**
 * A place's page from the map (FR-14): `/places/<id>`, and `?list=<id>` when
 * the map was opened on a list, so the page ranks the place on that list
 * (H5-85, `PlaceDetails` reads `?list`).
 */
export function placePageHref(placeId: string, listId: string | null): string {
  const path = `/places/${encodeURIComponent(placeId)}`;
  const list = listId?.trim();
  return list ? `${path}?list=${encodeURIComponent(list)}` : path;
}

/** The kind chips' URL value (`kinds=coffee,bar`), unknown words dropped. */
export function kindsFromUrl(raw: readonly string[]): FilterKind[] {
  return FILTER_KINDS.filter((kind) => raw.includes(kind));
}

/** F-32 (H-3): a camera named in the URL, `/map?lat=&lng=&z=`. */
export type UrlCamera = {
  readonly latitude: number;
  readonly longitude: number;
  readonly zoom: number;
};

const MAX_URL_LAT = 85.051128779806;
const MAX_URL_ZOOM = 22;

/**
 * F-32: `/map?lat=<lat>&lng=<lng>&z=<zoom>` opens the map there, ahead of the
 * camera the tab kept (a board state such as `zoomed-out` or `street` pairs
 * with a route this way). All three or nothing: a number each, in range.
 */
export function cameraFromUrl(params: {
  get(name: string): string | null;
}): UrlCamera | null {
  const num = (name: string): number | null => {
    const raw = params.get(name)?.trim() ?? "";
    if (raw === "") return null;
    const value = Number(raw);
    return Number.isFinite(value) ? value : null;
  };
  const latitude = num("lat");
  const longitude = num("lng");
  const zoom = num("z");
  if (latitude === null || longitude === null || zoom === null) return null;
  if (Math.abs(latitude) > MAX_URL_LAT || Math.abs(longitude) > 180)
    return null;
  if (zoom < 0 || zoom > MAX_URL_ZOOM) return null;
  return { latitude, longitude, zoom };
}

/**
 * C2-10: the URL follows the camera once it names one. A `/map?lat&lng&z`
 * link opens there (F-32); as the map moves, the same history entry is
 * rewritten to where it came to rest, so Back from a place (or a reload)
 * opens where you had panned, and the link in the address bar is the view
 * on screen. A URL with no camera is left alone: the tab's kept camera
 * (F-19) does that job, and a map opened plainly keeps a plain URL.
 * Null when there is nothing to rewrite.
 */
export function hrefFollowingCamera(
  href: string,
  camera: UrlCamera,
): string | null {
  const url = new URL(href);
  if (cameraFromUrl(url.searchParams) === null) return null;
  url.searchParams.set("lat", camera.latitude.toFixed(5));
  url.searchParams.set("lng", camera.longitude.toFixed(5));
  url.searchParams.set("z", String(Math.round(camera.zoom * 100) / 100));
  const next = url.toString();
  return next === href ? null : next;
}
