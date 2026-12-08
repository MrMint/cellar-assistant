/** Shared formatting utilities for place display components. */

/**
 * Place-type words the plain rule gets wrong (kit-rules `LABELS`, RA-5):
 * the boards' `label('place_type', …)` table.
 */
const PLACE_TYPE_LABELS: Readonly<Record<string, string>> = {
  cafe: "Café",
  coffee_shop: "Coffee shop",
  tea_room: "Tea room",
  eat_and_drink: "Food and drink",
  smoothie_juice_bar: "Juice bar",
  texmex_restaurant: "Tex-Mex restaurant",
  bar_and_grill_restaurant: "Bar and grill",
  breakfast_and_brunch_restaurant: "Breakfast and brunch",
  fast_food_restaurant: "Fast food",
};

/**
 * A place type's words, `label('place_type', …)` (RA-5, W-21): the kit's
 * own word where it has one, else the slug in sentence case
 * ("cocktail_bar" → "Cocktail bar", "coffee_shop" → "Coffee shop").
 */
export function formatCategoryName(category: string): string {
  const key = category
    .trim()
    .toLowerCase()
    .replace(/[\s-]+/g, "_");
  const known = PLACE_TYPE_LABELS[key];
  if (known !== undefined) return known;
  const words = key.split("_").filter(Boolean).join(" ");
  return words.charAt(0).toUpperCase() + words.slice(1);
}

/** The great-circle distance between two points, in metres. */
export function metersBetween(
  a: { latitude: number; longitude: number },
  b: { latitude: number; longitude: number },
): number {
  const rad = (deg: number) => (deg * Math.PI) / 180;
  const dLat = rad(b.latitude - a.latitude);
  const dLng = rad(b.longitude - a.longitude);
  const h =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(rad(a.latitude)) *
      Math.cos(rad(b.latitude)) *
      Math.sin(dLng / 2) ** 2;
  return 2 * 6_371_000 * Math.asin(Math.min(1, Math.sqrt(h)));
}

/** Formats a 4-digit time string like "0900" to "9:00 AM". */
export function formatTimeString(time: string): string {
  const hours = Number.parseInt(time.slice(0, 2), 10);
  const minutes = time.slice(2);
  const period = hours >= 12 ? "PM" : "AM";
  const displayHours = hours > 12 ? hours - 12 : hours === 0 ? 12 : hours;
  return `${displayHours}:${minutes} ${period}`;
}

/** Converts a numeric price level (1–4) to dollar signs. */
export function getPriceLevelText(level?: number | null): string | null {
  if (!level) return null;
  return "$".repeat(level);
}

/**
 * The toast after Mark visited. The first visit also takes the place off
 * Want to try (the server does that — `UserActor.recordPlaceInteraction`),
 * so the toast says so rather than letting the bookmark empty silently.
 */
export function visitToastText(
  willBeVisited: boolean,
  wasWantToTry: boolean,
): { message: string; description?: string } {
  if (!willBeVisited) return { message: "Unmarked" };
  return wasWantToTry
    ? { message: "Marked as visited", description: "Taken off Want to try." }
    : { message: "Marked as visited" };
}
