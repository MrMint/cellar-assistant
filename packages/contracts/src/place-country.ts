import type { LngLat } from "./places.ts";

/**
 * Is a place's point plausibly inside the country its address states?
 *
 * Found at production scale (7.17M places, 2026-12-10 dump): 772 places stated
 * `US` lie outside the United States and its territories — 27 with latitude
 * and longitude swapped (an Erie, PA hotel at lat −80), 237 with the
 * longitude's sign flipped, the rest foreign places Overture filed as US or
 * coordinates with a dropped digit — and 140 places sit in Antarctica. The
 * map clustered them over open ocean and named clusters after them.
 * `20261212022003_places_swapped_coordinates` repaired the swapped ones;
 * this check refuses new ones, on every path that writes `places.location`:
 * the Overture import (`normalizeOvertureRow`) and a person's own place
 * (`PlaceActor.create`, `normalizeCreateInput`).
 *
 * It knows two things, and only refuses what it is sure of:
 *
 * - South of 60°S is Antarctica (the Antarctic Treaty area). No country but
 *   `AQ` has a place there.
 * - The United States' extent: the states, Alaska with the Aleutians across
 *   the antimeridian, Hawaii with its northwestern islands, and the inhabited
 *   territories and outlying islands (PR, VI, GU, MP, AS, Wake, Palmyra,
 *   Johnston, Baker/Howland/Jarvis, Navassa), whose places Overture often
 *   files as `US`. The boxes are loose (they take in parts of Canada and
 *   Mexico): they catch a point in the wrong hemisphere, not one across a
 *   border. Checked against the dump: 772 of its 865,866 US places fall
 *   outside them, and every one sampled is wrong.
 *
 * Any other country passes. A per-country extent derived from the places
 * themselves was tried and refused real remote places (Ross River, Yukon), so
 * a country gets an entry here only when its boxes are checked by hand.
 *
 * Returns why the point is refused, or `null` when it may be stored.
 */
export const placeOutsideCountry = (
  countryCode: string | null,
  point: LngLat,
): string | null => {
  if (countryCode === null) return null;
  const country = countryCode.toUpperCase();
  if (point.lat < ANTARCTICA_NORTH && country !== "AQ") {
    return `location (${point.lng}, ${point.lat}) is in Antarctica, not ${country}`;
  }
  const extent = COUNTRY_EXTENTS[country];
  if (extent === undefined) return null;
  const inside = extent.some(
    ([south, north, west, east]) =>
      point.lat >= south &&
      point.lat <= north &&
      point.lng >= west &&
      point.lng <= east,
  );
  return inside
    ? null
    : `location (${point.lng}, ${point.lat}) is outside ${country}`;
};

/** The Antarctic Treaty area's northern edge, 60°S. */
const ANTARCTICA_NORTH = -60;

/** `[south, north, west, east]` in degrees; a box never crosses the antimeridian. */
type Box = readonly [number, number, number, number];

const COUNTRY_EXTENTS: Readonly<Record<string, readonly Box[]>> = {
  US: [
    [24.3, 49.5, -125.0, -66.8], // the lower 48
    [51.0, 71.6, -180.0, -129.9], // Alaska
    [51.0, 53.1, 172.4, 180.0], // the western Aleutians, east of the antimeridian
    [18.8, 28.6, -178.5, -154.7], // Hawaii, to Midway and Kure
    [17.6, 18.6, -68.0, -64.5], // Puerto Rico and the US Virgin Islands
    [13.2, 20.6, 144.6, 146.1], // Guam and the Northern Mariana Islands
    [-14.6, -11.0, -171.2, -168.1], // American Samoa, to Swains
    [19.1, 19.5, 166.4, 166.8], // Wake
    [5.7, 6.5, -162.6, -161.9], // Palmyra and Kingman Reef
    [16.5, 16.9, -169.7, -169.3], // Johnston
    [-0.6, 1.0, -176.8, -159.8], // Baker, Howland and Jarvis
    [18.2, 18.6, -75.2, -74.8], // Navassa
  ],
};
