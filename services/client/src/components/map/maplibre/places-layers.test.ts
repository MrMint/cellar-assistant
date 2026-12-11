/**
 * J-35: the places tiles' style layers. The renderer draws its marks from
 * these specs, so what a mark says and when it shows is tested here, against
 * MapLibre's own expression evaluator.
 */
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { DOTS_LAYER } from "@cellar-assistant/contracts/map-tiles";
import { kindColor, kindColorLight } from "@/lib/tokens";
import {
  INTERACTIVE_LAYER_IDS,
  LAYER_IDS,
  NEAREST_PLACE_LAYER_IDS,
} from "./constants";
import { DOT_TAP_PX } from "./mark-size";
import { mapPalette } from "./palette";
import { CLUSTER_LABEL, parsePinImage, REJECTED_OPACITY } from "./pin-art";
import {
  LABEL_FONT,
  nearestTapTarget,
  nearestWithin,
  PINS_FIRST_ZOOM,
  PLACES_LAYER_ORDER,
  type PlacesLayers,
  placeAtDot,
  placesLayers,
  resolveTap,
} from "./places-layers";
import { evaluateStyle } from "./style-eval";
import { PLACES_TILE_LAYERS, PLACES_TILE_SOURCE_ID } from "./tiles";

type Props = Record<string, string | number | boolean>;

const evaluate = (spec: unknown, props: Props): unknown =>
  evaluateStyle(spec, props);

const passes = (filter: unknown, props: Props): boolean =>
  filter === undefined || evaluateStyle(filter, props) === true;

const layers = (
  kinds: readonly ("coffee" | "food" | "bar" | "beer" | "wine")[] = [],
  wantToGo: ReadonlySet<string> = new Set(),
  kindsOnServer = false,
) =>
  placesLayers({ palette: mapPalette("dark"), kinds, wantToGo, kindsOnServer });

const bar = {
  id: "a",
  name: "Copper Lantern",
  kind: "cocktail_bar",
  ratingCount: 0,
  mine: false,
  reviewStatus: "approved",
  prio: 2,
};

/** Your place: on a list, band 0 (FR-2). */
const mine = { ...bar, id: "m", band: 0, rank: 4, prio: 0 };

const img = (layer: keyof PlacesLayers, props: Props) =>
  parsePinImage(
    String(evaluate(layers()[layer].layout?.["icon-image"], props)),
  );

/** Placement order: MapLibre places the top layer first. */
const placedBefore = (a: keyof PlacesLayers, b: keyof PlacesLayers) =>
  PLACES_LAYER_ORDER.indexOf(a) > PLACES_LAYER_ORDER.indexOf(b);

describe("the places layers read the places tiles", () => {
  test("every layer is on the tile source, on the right source layer (H-38)", () => {
    const all = layers();
    for (const layer of Object.values(all)) {
      assert.equal(layer.source, PLACES_TILE_SOURCE_ID);
    }
    assert.equal(all.clusters["source-layer"], PLACES_TILE_LAYERS.clusters);
    assert.equal(all.places["source-layer"], PLACES_TILE_LAYERS.places);
    assert.equal(all.dots["source-layer"], DOTS_LAYER);
    assert.deepEqual(
      [...PLACES_LAYER_ORDER].sort(),
      Object.keys(all).sort(),
      "every layer is mounted",
    );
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

describe("F-14 · L17: marks by zoom", () => {
  test("to z16 a pin draws only where it and its name both fit", () => {
    const { places } = layers();
    assert.equal(places.maxzoom, PINS_FIRST_ZOOM);
    assert.equal(places.layout?.["icon-allow-overlap"], false);
    assert.equal(places.layout?.["text-allow-overlap"], false);
    assert.equal(places.layout?.["icon-optional"], false);
    assert.equal(places.layout?.["text-optional"], false);
  });

  test("from z16 a pin draws wherever it fits; its name where it can", () => {
    const { placesFull } = layers();
    assert.equal(placesFull.minzoom, PINS_FIRST_ZOOM);
    assert.equal(placesFull.layout?.["icon-allow-overlap"], false);
    assert.equal(placesFull.layout?.["icon-optional"], false);
    assert.equal(placesFull.layout?.["text-optional"], true);
  });

  test("your places are always drawn, never only a dot", () => {
    const all = layers();
    assert.equal(all.mine.layout?.["icon-allow-overlap"], true);
    assert.equal(passes(all.mine.filter, mine), true);
    assert.equal(passes(all.mine.filter, bar), false);
    for (const key of ["places", "placesFull", "placeDots"] as const) {
      assert.equal(passes(all[key].filter, mine), false, key);
      assert.equal(passes(all[key].filter, bar), true, key);
    }
    // A tile from before #1092 (no prio): a list place is still yours.
    const { prio: _, ...old } = mine;
    assert.equal(passes(all.mine.filter, old), true);
  });

  test("clusters are always drawn, in the collision index", () => {
    const { clusters } = layers();
    assert.equal(clusters.layout?.["icon-allow-overlap"], true);
    assert.equal(clusters.layout?.["icon-ignore-placement"], false);
  });
});

describe("F-15 · FR-2: band 0 is a list place", () => {
  test("it draws your place's ring and its rank", () => {
    assert.deepEqual(img("mine", mine), {
      kind: "rank",
      band: 0,
      glyph: "bar",
      rank: 4,
    });
    assert.deepEqual(img("mine", { ...mine, band: 5, rank: 1 }), {
      kind: "rank",
      band: 5,
      glyph: "bar",
      rank: 1,
    });
  });

  test("a place on no list is a pin of its kind", () => {
    assert.deepEqual(img("places", bar), { kind: "place", glyph: "bar" });
    assert.deepEqual(img("places", { ...bar, kind: "hotel" }), {
      kind: "place",
      glyph: "hotel",
    });
  });
});

describe("F-16 · F-27: who wins the space", () => {
  test("your places, then their names, then clusters, then their words, then the rest", () => {
    assert.ok(placedBefore("mine", "placeLabels"));
    assert.ok(placedBefore("placeLabels", "clusters"));
    assert.ok(placedBefore("clusters", "clusterLabels"));
    assert.ok(placedBefore("clusterLabels", "places"));
    assert.ok(placedBefore("clusterLabels", "placesFull"));
    // The dots are under every mark.
    assert.equal(PLACES_LAYER_ORDER[0], "dots");
    assert.equal(PLACES_LAYER_ORDER[1], "placeDots");
  });

  test("prio is the sort key, 0 first, for pins and their names", () => {
    for (const key of ["places", "placesFull"] as const) {
      const sortKey = layers()[key].layout?.["symbol-sort-key"];
      const of = (props: Props) => Number(evaluate(sortKey, props));
      assert.ok(
        of({ ...bar, prio: 0 }) < of({ ...bar, prio: 1, rating: 2 }),
        key,
      );
      assert.ok(
        of({ ...bar, prio: 1, rating: 2 }) < of({ ...bar, prio: 2 }),
        key,
      );
      assert.ok(
        of({ ...bar, prio: 1, rating: 4.5 }) <
          of({ ...bar, prio: 1, rating: 3 }),
        key,
      );
      // Old tiles: a rated place outranks an unrated one.
      assert.ok(
        of({ ...bar, prio: undefined as never, rating: 4 }) < of(bar),
        key,
      );
    }
  });

  test("where your places crowd, the better rank draws on top; its name is placed first", () => {
    const all = layers();
    const draw = (p: Props) =>
      Number(evaluate(all.mine.layout?.["symbol-sort-key"], p));
    const place = (p: Props) =>
      Number(evaluate(all.placeLabels.layout?.["symbol-sort-key"], p));
    const best = { ...mine, band: 5, rank: 1 };
    const next = { ...mine, band: 5, rank: 2 };
    const low = { ...mine, band: 1, rank: 1 };
    assert.ok(draw(best) > draw(next) && draw(next) > draw(low));
    assert.ok(place(best) < place(next) && place(next) < place(low));
  });

  test("a cluster holding a list place keeps its label; then the bigger", () => {
    const all = layers();
    for (const key of ["clusters", "clusterLabels"] as const) {
      const of = (p: Props) =>
        Number(evaluate(all[key].layout?.["symbol-sort-key"], p));
      assert.ok(
        of({ count: 3, band: 0, rank: 2 }) < of({ count: 900_000 }),
        key,
      );
      assert.ok(of({ count: 900 }) < of({ count: 30 }), key);
    }
  });
});

describe("F-25 · L18/L19: kind colour, neutral clusters", () => {
  test("a pin and a dot take their kind's colour, in each theme", () => {
    for (const [theme, colours] of [
      ["dark", kindColor],
      ["light", kindColorLight],
    ] as const) {
      const all = placesLayers({
        palette: mapPalette(theme),
        kinds: [],
        wantToGo: new Set(),
      });
      const dot = (p: Props) =>
        evaluate(all.placeDots.paint?.["circle-color"], p);
      assert.equal(dot({ ...bar, kind: "cafe" }), colours.coffee, theme);
      assert.equal(dot({ ...bar, kind: "brewery" }), colours.beer, theme);
      assert.equal(dot({ ...bar, kind: "casino" }), colours.other, theme);
      const slot = (k: number | undefined) =>
        evaluate(
          all.dots.paint?.["circle-color"],
          k === undefined ? {} : { k },
        );
      assert.equal(slot(0), colours.food, theme);
      assert.equal(slot(4), colours.coffee, theme);
      assert.equal(slot(6), colours.hotel, theme);
      assert.equal(slot(7), colours.other, theme);
      // Before fix-wire's per-kind dots land, an untagged dot is other.
      assert.equal(slot(undefined), colours.other, theme);
      // The dots' halo is the map's paper.
      assert.equal(
        all.dots.paint?.["circle-stroke-color"],
        mapPalette(theme).rim,
      );
    }
  });

  test("a cluster is neutral: its picture is its count alone", () => {
    assert.deepEqual(img("clusters", { count: 83, band: 4, rank: 2 }), {
      kind: "cluster",
      count: 83,
    });
    assert.deepEqual(img("clusters", { count: 1_200_000 }), {
      kind: "cluster",
      count: 1_200_000,
    });
  });

  test("a cluster's words (L18): its best place up to 19, else area and lead", () => {
    const words = (p: Props) => JSON.stringify(evaluate(CLUSTER_LABEL, p));
    assert.match(
      words({ count: 13, name: "Saint Agnes", rank: 2 }),
      /Saint Agnes.*#2 · \+12 more/,
    );
    assert.match(
      words({ count: 400, area: "Shibuya", lead: "coffee" }),
      /Shibuya.*mostly coffee/,
    );
    assert.equal(
      evaluate(CLUSTER_LABEL, { count: 400, area: "Shibuya" }),
      "Shibuya",
    );
    assert.equal(
      evaluate(CLUSTER_LABEL, { count: 400, lead: "bar" }),
      "mostly bars",
    );
    assert.equal(evaluate(CLUSTER_LABEL, { count: 400 }), "");
  });
});

describe("F-26: dots", () => {
  test("a named place's dot is under its pin, so it shows when the pin does not fit", () => {
    const all = layers();
    assert.equal(all.placeDots.type, "circle");
    assert.ok(
      PLACES_LAYER_ORDER.indexOf("placeDots") <
        PLACES_LAYER_ORDER.indexOf("places"),
    );
  });

  test("a dot is not a button; a tap opens the nearest place within 22 px", () => {
    for (const id of [LAYER_IDS.DOTS, LAYER_IDS.PLACE_DOTS]) {
      assert.equal(
        (INTERACTIVE_LAYER_IDS as readonly string[]).includes(id),
        false,
        id,
      );
    }
    assert.ok(
      (NEAREST_PLACE_LAYER_IDS as readonly string[]).includes(
        LAYER_IDS.PLACE_DOTS,
      ),
    );
    assert.equal(DOT_TAP_PX, 22);
    const at = { x: 100, y: 100 };
    const points = [
      { id: "far", x: 121, y: 108 },
      { id: "near", x: 110, y: 104 },
      { id: "out", x: 100, y: 123 },
    ];
    assert.equal(nearestWithin(points, at, (p) => p, DOT_TAP_PX)?.id, "near");
    assert.equal(
      nearestWithin([points[2]], at, (p) => p ?? null, DOT_TAP_PX),
      null,
    );
  });
});

describe("a mark's label (PLC-17)", () => {
  test("is the place's name only, whatever its review status", () => {
    const { places } = layers();
    assert.equal(
      evaluate(places.layout?.["text-field"], {
        ...bar,
        reviewStatus: "pending",
      }),
      "Copper Lantern",
    );
  });

  test("a tap on a name opens the place it names", () => {
    assert.ok(INTERACTIVE_LAYER_IDS.includes(LAYER_IDS.PLACE_LABELS));
    assert.ok(INTERACTIVE_LAYER_IDS.includes(LAYER_IDS.PLACES));
    assert.ok(INTERACTIVE_LAYER_IDS.includes(LAYER_IDS.PLACES_FULL));
    assert.ok(INTERACTIVE_LAYER_IDS.includes(LAYER_IDS.MINE));
    assert.equal(
      INTERACTIVE_LAYER_IDS.includes(LAYER_IDS.CLUSTER_LABELS as never),
      false,
    );
  });

  test("a rejected place is dimmed (X27); a pending one is not", () => {
    const { places } = layers();
    const opacity = (p: Props) => evaluate(places.paint?.["icon-opacity"], p);
    assert.equal(
      opacity({ ...bar, reviewStatus: "rejected" }),
      REJECTED_OPACITY,
    );
    assert.equal(opacity({ ...bar, reviewStatus: "pending" }), 1);
  });
});

describe("the kind chips (H-1, FR-8) and the want-to-try badge", () => {
  const cafe = { ...bar, id: "c", kind: "cafe" };
  const pub = { ...bar, id: "p", kind: "beer_bar" };

  test("no chips: every place", () => {
    for (const p of [bar, cafe, pub, mine]) {
      assert.equal(
        passes(layers().places.filter, p) || passes(layers().mine.filter, p),
        true,
      );
    }
  });

  test("a chip keeps its kind's places, by the primary category's kind", () => {
    const all = layers(["coffee"]);
    assert.equal(passes(all.places.filter, cafe), true);
    assert.equal(passes(all.places.filter, bar), false);
    assert.equal(passes(all.placeDots.filter, bar), false);
    assert.equal(passes(all.dots.filter, { k: 4 }), true);
    assert.equal(passes(all.dots.filter, { k: 0 }), false);
    // Beer is its own slot now (FR-8): a beer bar is not a Bar pin.
    assert.equal(passes(layers(["bar"]).places.filter, pub), false);
    assert.equal(passes(layers(["beer"]).places.filter, pub), true);
  });

  test("with the chips on the request, the layers filter nothing", () => {
    const all = layers(["coffee"], new Set(), true);
    for (const key of ["places", "placesFull", "placeDots", "mine"] as const) {
      assert.equal(
        passes(all[key].filter, key === "mine" ? mine : bar),
        true,
        key,
      );
    }
    assert.equal(passes(all.dots.filter, { k: 0 }), true);
  });

  test("the badge shows on a saved place only (X08), and follows the chips", () => {
    const saved = new Set(["a"]);
    assert.equal(passes(layers([], saved).wantBadges.filter, bar), true);
    assert.equal(passes(layers([], saved).wantBadges.filter, cafe), false);
    assert.equal(
      passes(layers(["coffee"], saved).wantBadges.filter, bar),
      false,
    );
  });
});

describe("a tap on an unnamed dot (C2-9)", () => {
  // Screen space is lng/lat as x/y, so the numbers read as pixels.
  const project = ([lng, lat]: readonly [number, number]) => ({
    x: lng,
    y: lat,
  });
  const named = {
    layer: { id: LAYER_IDS.PLACE_DOTS },
    geometry: { type: "Point" as const, coordinates: [118, 100] },
    properties: { id: "named" },
  };
  const dots = {
    layer: { id: LAYER_IDS.DOTS },
    geometry: {
      type: "MultiPoint" as const,
      coordinates: [
        [140, 140],
        [101, 99],
      ],
    },
    properties: {},
  };

  test("the dots layer is searched", () => {
    assert.ok(
      (NEAREST_PLACE_LAYER_IDS as readonly string[]).includes(LAYER_IDS.DOTS),
    );
  });

  test("an unnamed dot under the finger wins over a named place 18 px away", () => {
    const target = nearestTapTarget(
      [named, dots],
      { x: 100, y: 100 },
      project,
      DOT_TAP_PX,
      LAYER_IDS.DOTS,
    );
    assert.deepEqual(target, { kind: "dot", lng: 101, lat: 99 });
  });

  test("with no dot nearer, the named place opens", () => {
    const target = nearestTapTarget(
      [named, dots],
      { x: 117, y: 101 },
      project,
      DOT_TAP_PX,
      LAYER_IDS.DOTS,
    );
    assert.equal(target?.kind, "feature");
    assert.equal(
      target?.kind === "feature" ? target.feature.properties.id : null,
      "named",
    );
    assert.equal(
      nearestTapTarget(
        [named],
        { x: 0, y: 0 },
        project,
        DOT_TAP_PX,
        LAYER_IDS.DOTS,
      ),
      null,
    );
  });

  test("the dot's place is the one drawn at it, not one a few px off", () => {
    const at = (id: string, lng: number, lat: number) => ({
      id,
      location: { coordinates: [lng, lat] },
    });
    const places = [at("beside", 106, 99), at("it", 101.5, 99.5)];
    assert.equal(placeAtDot(places, { x: 101, y: 99 }, project)?.id, "it");
    assert.equal(
      placeAtDot([places[0] ?? at("x", 0, 0)], { x: 101, y: 99 }, project),
      null,
    );
  });
});

describe("W2-D9: a name never takes a tap from a nearer mark", () => {
  const LABELS = LAYER_IDS.PLACE_LABELS;
  const label = {
    layer: { id: LABELS },
    geometry: { type: "Point", coordinates: [0, 0] },
  } as const;
  const pin = {
    layer: { id: LAYER_IDS.PLACES },
    geometry: { type: "Point", coordinates: [1, 1] },
  } as const;
  const dot = { kind: "dot", lng: 2, lat: 2 } as const;

  test("a tap on a name beside a dot opens the dot", () => {
    assert.deepEqual(
      resolveTap<typeof label>(label, () => dot, LABELS),
      dot,
    );
  });
  test("a tap on a name with no mark near opens the name's place", () => {
    assert.deepEqual(
      resolveTap(label, () => null, LABELS),
      {
        kind: "feature",
        feature: label,
      },
    );
  });
  test("a mark hit opens, and the map is not searched", () => {
    let searched = false;
    const target = resolveTap<TapLike>(
      pin,
      () => {
        searched = true;
        return dot;
      },
      LABELS,
    );
    assert.deepEqual(target, { kind: "feature", feature: pin });
    assert.equal(searched, false);
  });
  test("nothing hit: the nearest mark", () => {
    assert.deepEqual(
      resolveTap<TapLike>(undefined, () => dot, LABELS),
      dot,
    );
  });
});

type TapLike = {
  readonly layer: { readonly id: string };
  readonly geometry: GeoJSON.Geometry;
};
