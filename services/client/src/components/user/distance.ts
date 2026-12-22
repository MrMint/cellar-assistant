/**
 * Units (FR-1, Settings): how this device writes a distance. The locale's units
 * until one is chosen (START-26): kilometers, or miles where roads are in
 * them. No "use client" here: the distance formatters that server code
 * imports (search, Home, the map) call `formatDistanceIn` too, and a value
 * read across the client boundary is a stub on the server (F-158).
 * The device's choice and its hook live in `units.ts`.
 */
export type Units = "km" | "mi";

const NNBSP = " ";
const METRES_PER_MILE = 1609.344;

/**
 * A distance in the chosen units: "350 m" / "1.2 km" / "12 km", or
 * "0.2 mi" / "3.4 mi" / "12 mi". One place for every screen's distance,
 * so a choice here reaches them all.
 */
export const formatDistanceIn = (metres: number, units: Units): string => {
  if (units === "mi") {
    const miles = metres / METRES_PER_MILE;
    return miles < 10
      ? `${miles.toFixed(1)}${NNBSP}mi`
      : `${Math.round(miles)}${NNBSP}mi`;
  }
  if (metres < 1000) return `${Math.round(metres)}${NNBSP}m`;
  const km = metres / 1000;
  return km < 10 ? `${km.toFixed(1)}${NNBSP}km` : `${Math.round(km)}${NNBSP}km`;
};
