/**
 * The kind chips (Coffee, Food, Bar, Beer, Wine) as the server's category
 * filter (FR-5, F-18). A chip that filtered pins on the client alone left
 * the clusters counting every place; sent as `categories`, the tiles and
 * `Query.mapInView` both filter clusters and points, through the one
 * predicate they share (the place's kind or any of its categories).
 *
 * Food and Bar have no `ItemType`, so a chip maps to categories, never to
 * item types. The categories are the ones the map knows by name, each put
 * under the chip `filterKindOfCategory` gives it, plus the restaurant
 * subtypes the data carries (food's `_restaurant` suffix rule, which a
 * server list cannot express).
 */

import {
  MAP_KIND_CATEGORIES,
  type MapKind,
} from "@cellar-assistant/contracts/map-tiles";
import {
  type FilterKind,
  filterKindOfCategory,
  kindPasses,
  withBarKinds,
} from "../core/map-places";
import { KNOWN_CATEGORIES } from "../maplibre/pin-art";
import type { PlaceCategory } from "../types";

/**
 * The `_restaurant` categories in `PlaceCategory`, from the shared kind table
 * (`MAP_KIND_CATEGORIES.food`, F-24). Measured on prod-size data (7,173,575
 * places, 2026-12-11): these seven are every distinct `primary_category`
 * ending in `_restaurant`.
 */
export const RESTAURANT_SUBTYPES = MAP_KIND_CATEGORIES.food.filter((c) =>
  c.endsWith("_restaurant"),
) as readonly PlaceCategory[];

const ALL: readonly string[] = Array.from(
  new Set([...KNOWN_CATEGORIES, ...Object.values(MAP_KIND_CATEGORIES).flat()]),
);

/**
 * FR-8: the chips as the tile request's `kinds=` (every chip is a
 * `MapKind`), sorted; undefined for no chips. The server then matches a
 * place by its primary category's kind, and at z ≤ 12 reads the counts from
 * the index rather than every place. Bar asks for beer and wine places too
 * (FRESH-16).
 */
export function chipKinds(kinds: readonly FilterKind[]): MapKind[] | undefined {
  if (kinds.length === 0) return undefined;
  return Array.from(new Set<MapKind>(withBarKinds(kinds))).sort();
}

/** The categories a set of chips holds, sorted; undefined for no chips. */
export function kindCategories(
  kinds: readonly FilterKind[],
): PlaceCategory[] | undefined {
  if (kinds.length === 0) return undefined;
  return ALL.filter((c) => kindPasses(filterKindOfCategory(c), kinds))
    .sort()
    .map((c) => c as PlaceCategory);
}

/**
 * Item types' categories and the chips' together: each narrows the other
 * (the places both hold). When they share nothing, the chips win, since
 * they are the filter the person last touched on the map.
 */
export function combineCategories(
  fromItemTypes: readonly PlaceCategory[] | undefined,
  fromKinds: readonly PlaceCategory[] | undefined,
): PlaceCategory[] | undefined {
  if (!fromKinds) return fromItemTypes ? [...fromItemTypes] : undefined;
  if (!fromItemTypes) return [...fromKinds];
  const types = new Set(fromItemTypes);
  const both = fromKinds.filter((c) => types.has(c));
  return both.length > 0 ? both : [...fromKinds];
}
