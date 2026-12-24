import { PLACE_CATEGORY_TIERS } from "@cellar-assistant/contracts/place-categories";

/**
 * Where a drink is drunk, not taken home: the venues a place can be filed
 * under, and what Google and Overture call the same ones. A shop, or no
 * kind, lands.
 */
export const WAITING_KINDS: ReadonlySet<string> = new Set([
  ...PLACE_CATEGORY_TIERS.venues,
  "brewpub",
  "speakeasy",
  "night_club",
  "bistro",
  "brasserie",
  "pizzeria",
]);

export const waitsAt = (kind: string | null | undefined): boolean => {
  if (kind == null) return false;
  const slug = kind.toLowerCase();
  // `espresso_bar`, `italian_restaurant`: the providers' longer names.
  return WAITING_KINDS.has(slug) || /_(bar|restaurant)$/.test(slug);
};
