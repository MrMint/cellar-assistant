/**
 * J-35: the places tiles' style layers. The renderer draws its marks from
 * these specs, so what a mark says and when it shows is tested here, against
 * MapLibre's own expression evaluator.
 */
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { INTERACTIVE_LAYER_IDS, LAYER_IDS } from "./constants";
import { mapPalette } from "./palette";
import { parsePinImage, REJECTED_OPACITY } from "./pin-art";
import { LABEL_FONT, PLACES_LAYER_ORDER, placesLayers } from "./places-layers";
import { evaluateStyle } from "./style-eval";
import { PLACES_TILE_LAYERS, PLACES_TILE_SOURCE_ID } from "./tiles";

type Props = Record<string, string | number | boolean>;

const evaluate = (spec: unknown, props: Props): unknown =>
  evaluateStyle(spec, props);

const passes = (filter: unknown, props: Props): boolean =>
  filter === undefined || evaluateStyle(filter, props) === true;

const layers = (
  kinds: readonly ("coffee" | "food" | "bar")[] = [],
  wantToGo: ReadonlySet<string> = new Set(),
) => placesLayers({ palette: mapPalette("dark"), kinds, wantToGo });

const bar = {
  id: "a",
  name: "Copper Lantern",
  kind: "cocktail_bar",
  ratingCount: 0,
  mine: false,
  reviewStatus: "approved",
};

describe("the places layers read the places tiles", () => {
  test("every layer is on the tile source, on the right source layer (H-38)", () => {
    const all = layers();
    for (const layer of Object.values(all)) {
      assert.equal(layer.source, PLACES_TILE_SOURCE_ID);
    }
    assert.equal(all.clusters["source-layer"], PLACES_TILE_LAYERS.clusters);
    assert.equal(all.places["source-layer"], PLACES_TILE_LAYERS.places);
  });

  test("H5-127: labels ask the glyph server for a stack it serves", () => {
    // The CARTO positron and dark-matter styles' bold label stack (style.json,
    // Dec 2026): their glyph server answers it, and the basemap's own labels
    // already hold it. "Open Sans Semibold,Arial Unicode MS Bold" 404'd.
    const served = [
      "Montserrat SemiBold",
      "Open Sans Bold",
      "Noto Sans Regular",
      "Noto Sans CJK JP Regular",
    ];
    assert.deepEqual(LABEL_FONT, served);
    for (const layer of Object.values(layers())) {
      const font = layer.layout?.["text-font"];
      if (font !== undefined) assert.deepEqual(font, served, layer.id);
    }
  });
});

describe("a mark's picture (PLC-6, WALK-28, RA-9)", () => {
  const image = (props: Props) =>
    parsePinImage(
      String(evaluate(layers().places.layout?.["icon-image"], props)),
    );

  test("an unranked place is the neutral disc with its kind's glyph", () => {
    assert.deepEqual(image(bar), { kind: "place", glyph: "cocktail" });
    assert.deepEqual(image({ ...bar, kind: "coffee_shop" }), {
      kind: "place",
      glyph: "coffee",
    });
    assert.deepEqual(image({ ...bar, kind: "tea_house" }), {
      kind: "place",
      glyph: "tea",
    });
    assert.deepEqual(image({ ...bar, kind: "whiskey_bar" }), {
      kind: "place",
      glyph: "spirit",
    });
  });

  test("band 0 is not ranked: no band colour", () => {
    assert.equal(image({ ...bar, band: 0 })?.kind, "place");
  });

  test("a ranked place is its rank chip in the band's colour", () => {
    assert.deepEqual(image({ ...bar, band: 4 }), {
      kind: "rank",
      band: 4,
      glyph: "cocktail",
      rank: null,
    });
    assert.deepEqual(image({ ...bar, band: 5, rank: 10 }), {
      kind: "rank",
      band: 5,
      glyph: "cocktail",
      rank: 10,
    });
  });

  test("a ranked place with a photo is the photo pin; unranked keeps the disc", () => {
    assert.deepEqual(image({ ...bar, band: 3, photoId: "f1", rank: 47 }), {
      kind: "photo",
      band: 3,
      glyph: "cocktail",
      placeId: "a",
      rank: 47,
    });
    assert.equal(image({ ...bar, photoId: "f1" })?.kind, "place");
  });

  test("a cluster is a count disc, neutral until the tile names its band", () => {
    const cluster = layers().clusters;
    const name = (props: Props) =>
      parsePinImage(String(evaluate(cluster.layout?.["icon-image"], props)));
    assert.deepEqual(name({ id: "c", count: 7 }), {
      kind: "cluster",
      band: null,
      count: 7,
    });
    assert.deepEqual(name({ id: "c", count: 7, band: 5 }), {
      kind: "cluster",
      band: 5,
      count: 7,
    });
  });

  test("a cluster's count is in its disc, so touching discs never mix digits (F-144's '83')", () => {
    const cluster = layers().clusters;
    const sprite = String(
      evaluate(cluster.layout?.["icon-image"], { id: "c", count: 28 }),
    );
    const other = String(
      evaluate(cluster.layout?.["icon-image"], { id: "d", count: 3 }),
    );
    assert.notEqual(sprite, other);
    // The text beside it is the name label, never the bare count.
    assert.equal(
      String(
        evaluate(layers().clusterLabels.layout?.["text-field"], {
          id: "c",
          count: 28,
        }),
      ),
      "",
    );
  });

  test("a cluster is named for its best place, its rank and how many more (F-144)", () => {
    const label = (props: Props) =>
      String(evaluate(layers().clusterLabels.layout?.["text-field"], props));
    assert.equal(
      label({ id: "c", count: 13, name: "Saint Agnes", rank: 2, band: 5 }),
      "Saint Agnes\n#2 · +12 more",
    );
    assert.equal(
      label({ id: "c", count: 9, name: "Corkscrew" }),
      "Corkscrew\n+8 more",
    );
  });
});

describe("a mark's label (PLC-17)", () => {
  test("is the place's name only, whatever its review status", () => {
    const label = layers().placeLabels.layout?.["text-field"];
    for (const reviewStatus of ["approved", "pending", "rejected"]) {
      assert.equal(
        String(evaluate(label, { ...bar, reviewStatus })),
        "Copper Lantern",
      );
    }
  });

  test("a mark is always drawn; only its name gives way", () => {
    const all = layers();
    for (const marks of [all.places, all.clusters]) {
      const layout = marks.layout ?? {};
      assert.equal(layout["icon-allow-overlap"], true, marks.id);
      // In the collision index, so names collide against it.
      assert.notEqual(layout["icon-ignore-placement"], true, marks.id);
    }
    for (const names of [all.placeLabels, all.clusterLabels]) {
      const layout = names.layout ?? {};
      assert.notEqual(layout["text-allow-overlap"], true, names.id);
      assert.notEqual(layout["text-ignore-placement"], true, names.id);
    }
  });

  test("F-179: the names are text-only layers, under every mark", () => {
    const all = layers();
    // A mark's layer draws no name, so no name is placed before a mark.
    for (const marks of [all.places, all.clusters]) {
      assert.equal(marks.layout?.["text-field"], undefined, marks.id);
    }
    for (const names of [all.placeLabels, all.clusterLabels]) {
      assert.equal(names.layout?.["icon-image"], undefined, names.id);
    }
    // MapLibre places the top layer first: every mark sits above every name.
    const at = (key: (typeof PLACES_LAYER_ORDER)[number]) =>
      PLACES_LAYER_ORDER.indexOf(key);
    for (const mark of ["clusters", "places", "wantBadges"] as const) {
      assert.ok(at(mark) > at("placeLabels"), mark);
      assert.ok(at(mark) > at("clusterLabels"), mark);
    }
    assert.deepEqual(
      [...PLACES_LAYER_ORDER].sort(),
      Object.keys(all).sort(),
      "every layer is mounted",
    );
  });

  test("F-179: a tap on a name opens the place it names; on a mark, the mark's", () => {
    const all = layers();
    // The name is a place's own feature: the click reads the same `id`.
    assert.equal(all.placeLabels["source-layer"], PLACES_TILE_LAYERS.places);
    assert.deepEqual(all.placeLabels.filter, all.places.filter);
    assert.ok(
      (INTERACTIVE_LAYER_IDS as readonly string[]).includes(all.placeLabels.id),
    );
    // Where a mark and a name meet, the mark is on top: the click's first
    // feature is the mark (interactive layers are returned top-down).
    assert.ok(
      INTERACTIVE_LAYER_IDS.includes(LAYER_IDS.PLACES) &&
        PLACES_LAYER_ORDER.indexOf("places") >
          PLACES_LAYER_ORDER.indexOf("placeLabels"),
    );
    // A cluster's name is not a target: its id is a grid cell, no place.
    assert.ok(
      !(INTERACTIVE_LAYER_IDS as readonly string[]).includes(
        all.clusterLabels.id,
      ),
    );
  });

  test("a rejected place is dimmed (X27); a pending one is not", () => {
    const opacity = layers().places.paint?.["icon-opacity"];
    assert.equal(
      evaluate(opacity, { ...bar, reviewStatus: "rejected" }),
      REJECTED_OPACITY,
    );
    assert.equal(evaluate(opacity, { ...bar, reviewStatus: "pending" }), 1);
  });
});

describe("the kind chips and the want-to-try badge", () => {
  test("no chips: every place", () => {
    assert.equal(passes(layers().places.filter, bar), true);
  });

  test("a chip keeps its kind's places, by the list's own rule", () => {
    const coffee = layers(["coffee"]).places.filter;
    assert.equal(passes(coffee, { ...bar, kind: "cafe" }), true);
    assert.equal(passes(coffee, bar), false);
    const food = layers(["food"]).places.filter;
    assert.equal(passes(food, { ...bar, kind: "ramen_restaurant" }), true);
    assert.equal(passes(food, { ...bar, kind: "diner" }), true);
    assert.equal(passes(food, bar), false);
    const both = layers(["bar", "coffee"]).places.filter;
    assert.equal(passes(both, bar), true);
    assert.equal(passes(both, { ...bar, kind: "cafe" }), true);
  });

  test("the badge shows on a saved place only (X08)", () => {
    const badges = layers([], new Set(["a"])).wantBadges.filter;
    assert.equal(passes(badges, bar), true);
    assert.equal(passes(badges, { ...bar, id: "b" }), false);
  });

  test("the badge follows the chips too", () => {
    const badges = layers(["coffee"], new Set(["a"])).wantBadges.filter;
    assert.equal(passes(badges, bar), false);
  });
});
