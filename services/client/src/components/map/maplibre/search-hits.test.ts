import { describe, expect, it } from "bun:test";
import type { PlaceRank } from "../core/place-ranks";
import type { PlaceResult } from "../types";
import { INTERACTIVE_LAYER_IDS, LAYER_IDS } from "./constants";
import { pinGlyphOf, pinImageName } from "./pin-art";
import { searchHitFeatures } from "./SearchHitsLayer";

const hit = (id: string, category: string): PlaceResult => ({
  id,
  name: `Place ${id}`,
  primary_category: category,
  categories: [category],
  location: { coordinates: [-89.4, 43.07] },
});

describe("search hits as named pins (Map board search-map, H5-90)", () => {
  const ranks = new Map<string, PlaceRank>([
    ["a", { rank: 4, band: 5, listId: "l", listName: "L", of: 9 }],
  ]);

  it("draws every hit but the selected one, named, as the tiles would mark it", () => {
    const data = searchHitFeatures(
      [hit("a", "brewery"), hit("b", "cafe"), hit("c", "pub")],
      ranks,
      "c",
    );
    expect(data.features.map((f) => f.properties?.id)).toEqual(["a", "b"]);
    expect(data.features[0]?.properties).toEqual({
      id: "a",
      name: "Place a",
      image: pinImageName({
        kind: "rank",
        band: 5,
        glyph: pinGlyphOf("brewery"),
        rank: 4,
      }),
    });
    expect(data.features[1]?.properties?.image).toBe(
      pinImageName({ kind: "place", glyph: pinGlyphOf("cafe") }),
    );
  });

  it("draws nothing without a search, and a tap on a hit opens it", () => {
    expect(searchHitFeatures([], ranks, null).features).toEqual([]);
    expect(INTERACTIVE_LAYER_IDS).toContain(LAYER_IDS.SEARCH_HITS);
  });
});
