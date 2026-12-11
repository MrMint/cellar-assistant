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
import {
  KNOWN_CATEGORIES,
  kindOfCategory,
  type PinImage,
  parsePinImage,
  pinGlyphOf,
  pinImageName,
  stylePinImages,
} from "./pin-art";

describe("pin image names", () => {
  test("round-trip", () => {
    const images: PinImage[] = [
      { kind: "place", glyph: "beer" },
      { kind: "rank", band: 5, glyph: "wine", rank: 10 },
      { kind: "rank", band: 1, glyph: "food", rank: null },
      { kind: "photo", band: 3, glyph: "coffee", placeId: "0f9c-11", rank: 47 },
      { kind: "cluster", band: null, count: null },
      { kind: "cluster", band: 2, count: 28 },
      { kind: "want" },
    ];
    for (const image of images) {
      assert.deepEqual(parsePinImage(pinImageName(image)), image);
    }
  });

  test("names that are not ours, or are malformed, are refused", () => {
    for (const name of [
      "airport-11",
      "ca-place:hammer",
      "ca-rank:9:wine:",
      "ca-photo:3:wine::",
      "ca-badge:other",
      "ca-place:constructor",
    ]) {
      assert.equal(parsePinImage(name), null, name);
    }
  });
});

describe("glyphs and kinds", () => {
  test("a category's glyph", () => {
    assert.equal(pinGlyphOf("brewery"), "beer");
    assert.equal(pinGlyphOf("whiskey_bar"), "spirit");
    assert.equal(pinGlyphOf("tea_house"), "tea");
    assert.equal(pinGlyphOf("hotel"), "food");
    assert.equal(pinGlyphOf(undefined), "food");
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
