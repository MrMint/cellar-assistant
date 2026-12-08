/**
 * A place category's pin icon name. The map's marks now come from the places
 * vector tiles (`../PlacesTileLayers.tsx`, J-35); this table survives for the
 * glyph a category draws (`../pin-art.ts`, `core/place-glyph.ts`), so a row
 * and its pin show the same picture (F-192).
 *
 * PLC-17: the GeoJSON pin pipeline that labelled a pin with its review
 * status ("Not approved") is gone; a pin's label is its name.
 */

// ============================================================================
// Icon name mapping
// ============================================================================

const CATEGORY_ICON_MAP: Record<string, string> = {
  winery: "poi-wine",
  wine_bar: "poi-wine",
  wine_tasting_room: "poi-wine",
  vineyard: "poi-wine",
  wine_shop: "poi-wine",
  wine_wholesaler: "poi-wine",
  brewery: "poi-beer",
  beer_bar: "poi-beer",
  beer_garden: "poi-beer",
  taproom: "poi-beer",
  pub: "poi-beer",
  sports_bar: "poi-beer",
  cocktail_bar: "poi-cocktail",
  bar: "poi-cocktail",
  lounge: "poi-cocktail",
  whiskey_bar: "poi-spirit",
  distillery: "poi-spirit",
  liquor_store: "poi-spirit",
  beer_wine_and_spirits: "poi-spirit",
  cafe: "poi-coffee",
  coffee_shop: "poi-coffee",
  coffee_roastery: "poi-coffee",
  coffee_roaster: "poi-coffee",
  restaurant: "poi-restaurant",
  steakhouse: "poi-restaurant",
  italian_restaurant: "poi-restaurant",
  french_restaurant: "poi-restaurant",
  japanese_restaurant: "poi-restaurant",
  sushi_restaurant: "poi-restaurant",
  mexican_restaurant: "poi-restaurant",
  thai_restaurant: "poi-restaurant",
  chinese_restaurant: "poi-restaurant",
  gastropub: "poi-restaurant",
  tapas_bar: "poi-restaurant",
  grocery_store: "poi-grocery",
  supermarket: "poi-grocery",
  specialty_grocery_store: "poi-grocery",
  organic_grocery_store: "poi-grocery",
  beverage_store: "poi-grocery",
  specialty_store: "poi-grocery",
  hotel: "poi-hotel",
  resort: "poi-hotel",
  casino: "poi-hotel",
  music_venue: "poi-hotel",
  sake_bar: "poi-wine",
  izakaya: "poi-restaurant",
  tea_house: "poi-coffee",
  tea_shop: "poi-coffee",
  bubble_tea: "poi-coffee",
};

export function categoryToIcon(primaryCategory: string): string {
  return CATEGORY_ICON_MAP[primaryCategory] ?? "poi-default";
}
