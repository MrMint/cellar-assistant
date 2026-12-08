/**
 * A place's row glyph, kept out of any `"use client"` module on purpose.
 *
 * The search page's `SearchSections` is a server component and calls
 * `placeGlyph()` to pick a place row's picture. Called from the server, an
 * export of a `"use client"` module is only a client-reference stub, and
 * calling it throws ("Attempted to call placeGlyph() from the server"), which
 * took the whole search page down whenever a place was among the results. So
 * this module has no directive and imports only server-safe code: icons, the
 * pin icon mapping and the place kind.
 * `src/lib/dev-checks/client-boundary.ts` (rule 1) guards the shape.
 */
import { createLucideIcon } from "lucide-react";
import { Cocktail } from "@/components/app/icons";
import {
  BeerGlyph,
  CoffeeGlyph,
  FoodGlyph,
  SpiritGlyph,
  TeaGlyph,
  WineGlyph,
} from "@/components/app/parts/glyphs";
import { categoryToIcon } from "../maplibre/utils/geoJsonTransform";
import type { PlaceResult } from "../types";
import { type PlaceKind, placeKind } from "./map-places";

/** Each kind's glyph, shared with the rows (Map board). */
export const KIND_GLYPH = {
  coffee: CoffeeGlyph,
  food: FoodGlyph,
  bar: Cocktail,
  other: FoodGlyph,
} as const;

/**
 * A shop: the shopping bag the Places boards draw for a liquor store, a
 * bottle shop or a grocer (FI3-16), not the bar's cocktail glass. Lucide's
 * bag is not the board's, so it is drawn here from the board's path.
 */
export const ShopGlyph = createLucideIcon("place-shop", [
  ["path", { d: "M5 8h14l-1 12H6z", key: "bag" }],
  ["path", { d: "M9 8V6a3 3 0 0 1 6 0v2", key: "handle" }],
]);

/** The categories the boards' `shop` kind holds (Places-Place `KIND_OF`). */
const SHOP_CATEGORIES = new Set([
  "liquor_store",
  "beverage_store",
  "wine_shop",
  "bottle_shop",
  "supermarket",
  "grocery_store",
  "convenience_store",
  "organic_grocery_store",
  "shopping",
  "retail",
]);

/** Whether a place's category is a shop (draws the bag). */
export const isShopCategory = (category: string | null | undefined) =>
  category !== null &&
  category !== undefined &&
  SHOP_CATEGORIES.has(category.toLowerCase());

/** Tea houses have their own glyph (Map board § Components), as the pins. */
const TEA_CATEGORIES = new Set(["tea_house", "tea_shop", "bubble_tea"]);

/** The pin's category icon (`categoryToIcon`) as the kit's row glyph. */
const PIN_ICON_GLYPH: Record<string, (typeof KIND_GLYPH)[PlaceKind]> = {
  "poi-wine": WineGlyph,
  "poi-beer": BeerGlyph,
  "poi-cocktail": Cocktail,
  "poi-spirit": SpiritGlyph,
  "poi-coffee": CoffeeGlyph,
  "poi-restaurant": FoodGlyph,
  "poi-default": FoodGlyph,
};

/**
 * A place's row glyph: the same picture its pin draws (F-192), so a beer
 * bar's row shows the beer glyph its pin shows, not the bar kind's glass.
 * A pin icon the kit draws no glyph for (grocery, hotel) falls back to the
 * kind's.
 */
export function placeGlyph(
  place: Pick<PlaceResult, "primary_category" | "categories">,
): (typeof KIND_GLYPH)[PlaceKind] | typeof ShopGlyph {
  // FI3-16: a shop's row shows the bag, as its page's pin does.
  if (isShopCategory(place.primary_category)) return ShopGlyph;
  // H5-14: a tea house's row shows the tea glyph its pin draws.
  if (TEA_CATEGORIES.has(place.primary_category)) return TeaGlyph;
  return (
    PIN_ICON_GLYPH[categoryToIcon(place.primary_category)] ??
    KIND_GLYPH[placeKind(place)]
  );
}
