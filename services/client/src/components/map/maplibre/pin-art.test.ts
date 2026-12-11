/**
 * The map's sprite names round-trip, and a name that is not ours is left to
 * MapLibre (`styleimagemissing` fires for the basemap's own icons too).
 */
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import {
  MAP_KIND_CATEGORIES,
  mapKindOf,
} from "@cellar-assistant/contracts/map-tiles";
import { MAP_KIND_ORDER } from "@/lib/tokens";
import {
  KNOWN_CATEGORIES,
  kindExpression,
  kindOfCategory,
  PIN_GLYPHS,
  type PinImage,
  parsePinImage,
  pinGlyphOf,
  pinImageName,
  stylePinImages,
} from "./pin-art";
import { evaluateStyle } from "./style-eval";

describe("pin image names", () => {
  test("round-trip", () => {
    const images: PinImage[] = [
      { kind: "place", glyph: "beer" },
      { kind: "place", glyph: "hotel" },
      { kind: "rank", band: 5, glyph: "wine", rank: 10 },
      { kind: "rank", band: 1, glyph: "food", rank: null },
      // FR-2: band 0 is a list place too, with its rank.
      { kind: "rank", band: 0, glyph: "coffee", rank: 3 },
      { kind: "cluster", count: null },
      { kind: "cluster", count: 1_200_000 },
      { kind: "want" },
      { kind: "lit", mark: { kind: "rank", band: 0, glyph: "shop", rank: 2 } },
    ];
    for (const image of images) {
      assert.deepEqual(parsePinImage(pinImageName(image)), image);
    }
  });

  test("names that are not ours, or are malformed, are refused", () => {
    for (const name of [
      "airport-11",
      "ca-place:hammer",
      "ca-place:cocktail",
      "ca-rank:9:wine:",
      "ca-rank::wine:",
      "ca-photo:3:wine:abc:",
      "ca-cluster:2:28",
      "ca-badge:other",
      "ca-place:constructor",
    ]) {
      assert.equal(parsePinImage(name), null, name);
    }
  });
});

describe("glyphs and kinds", () => {
  test("a category's glyph is its kind (L19: 8 kinds)", () => {
    assert.equal(pinGlyphOf("brewery"), "beer");
    assert.equal(pinGlyphOf("wine_bar"), "wine");
    assert.equal(pinGlyphOf("cocktail_bar"), "bar");
    assert.equal(pinGlyphOf("cafe"), "coffee");
    assert.equal(pinGlyphOf("thai_restaurant"), "food");
    assert.equal(pinGlyphOf("hotel"), "hotel");
    assert.equal(pinGlyphOf("liquor_store"), "shop");
    assert.equal(pinGlyphOf("casino"), "other");
    assert.equal(pinGlyphOf(undefined), "other");
  });

  test("every kind has a glyph, and only other is the filled dot", () => {
    for (const kind of MAP_KIND_ORDER) {
      assert.ok(Object.hasOwn(PIN_GLYPHS, kind), kind);
      assert.equal(PIN_GLYPHS[kind].length === 0, kind === "other", kind);
    }
  });

  test("the style's kind is mapKindOf on the tile's category (FR-8)", () => {
    for (const category of [
      ...KNOWN_CATEGORIES,
      ...Object.values(MAP_KIND_CATEGORIES).flat(),
      "ramen_restaurant",
      "laundromat",
      "",
    ]) {
      assert.equal(
        evaluateStyle(kindExpression(), { kind: category }),
        mapKindOf(category) ?? "other",
        category,
      );
    }
    assert.equal(evaluateStyle(kindExpression(), {}), "other");
  });

  test("every known category has the list's kind", () => {
    assert.equal(kindOfCategory("cafe"), "coffee");
    assert.equal(kindOfCategory("pub"), "bar");
    assert.equal(kindOfCategory("thai_restaurant"), "food");
    assert.equal(kindOfCategory("hotel"), "other");
    assert.equal(new Set(KNOWN_CATEGORIES).size, KNOWN_CATEGORIES.length);
  });

  test("the pins' kind is the tiles' and the index's (F-24, mapKindOf)", () => {
    for (const category of [
      ...KNOWN_CATEGORIES,
      ...Object.values(MAP_KIND_CATEGORIES).flat(),
    ]) {
      const kind = mapKindOf(category);
      const want =
        kind === "beer" || kind === "wine"
          ? "bar"
          : kind === "coffee" || kind === "food" || kind === "bar"
            ? kind
            : "other";
      assert.equal(kindOfCategory(category), want, category);
    }
  });
});

describe("stylePinImages", () => {
  test("is empty while the style is still loading, rather than throwing", () => {
    const loading = {
      listImages(): string[] {
        throw new Error("Style is not done loading.");
      },
    };
    assert.deepEqual(stylePinImages(loading), []);
  });

  test("keeps only our sprites, parsed", () => {
    const ready = { listImages: () => ["basemap-icon", "ca-place:wine"] };
    assert.deepEqual(stylePinImages(ready), [
      { id: "ca-place:wine", image: { kind: "place", glyph: "wine" } },
    ]);
  });
});
