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
import { Cocktail } from "@/components/app/icons";
import {
  BeerGlyph,
  CoffeeGlyph,
  FoodGlyph,
  SpiritGlyph,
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
): (typeof KIND_GLYPH)[PlaceKind] {
  return (
    PIN_ICON_GLYPH[categoryToIcon(place.primary_category)] ??
    KIND_GLYPH[placeKind(place)]
  );
}
