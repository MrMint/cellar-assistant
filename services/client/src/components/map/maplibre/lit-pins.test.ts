/**
 * Map-desktop `pin-hover` and `plan-select` (H5C-mapa-2, DSB-24's pin half):
 * the hovered place and the picks draw lit, their own mark in an ink ring a
 * size up, on a layer above the marks that the pointer finds first. And the
 * plan (`plan`, DSB-25) draws a straight dashed line and numbered stops.
 */
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import type { PlaceResult } from "../types";
import { INTERACTIVE_LAYER_IDS, LAYER_IDS } from "./constants";
import { planFeatures } from "./PlanRouteLayer";
import { mapPalette } from "./palette";
import { LIT_PREFIX, parsePinImage, pinImageName } from "./pin-art";
import { LIT_SCALE, PLACES_LAYER_ORDER, placesLayers } from "./places-layers";

describe("lit marks", () => {
  test("a lit mark's name wraps the mark's own, and reads back", () => {
    const mark = { kind: "rank", band: 5, glyph: "beer", rank: 8 } as const;
    const name = pinImageName({ kind: "lit", mark });
    assert.ok(name.startsWith(LIT_PREFIX));
    assert.deepEqual(parsePinImage(name), { kind: "lit", mark });
  });

  test("only a place's mark lights: a cluster or a badge does not", () => {
    assert.equal(parsePinImage(`${LIT_PREFIX}ca-cluster:3:12`), null);
    assert.equal(parsePinImage(`${LIT_PREFIX}ca-badge:want`), null);
  });

  test("the lit layer draws exactly the lit ids, a size up, over the marks", () => {
    const layers = placesLayers({
      palette: mapPalette("dark"),
      kinds: [],
      wantToGo: new Set(),
      lit: ["p1", "p2"],
    });
    assert.deepEqual(layers.lit.filter, [
      "all",
      ["boolean", true],
      ["in", ["get", "id"], ["literal", ["p1", "p2"]]],
    ]);
    assert.equal(layers.lit.layout?.["icon-size"], LIT_SCALE);
    assert.ok(
      PLACES_LAYER_ORDER.indexOf("lit") > PLACES_LAYER_ORDER.indexOf("places"),
    );
    // The pointer finds the lit mark before the mark under it.
    assert.ok(
      INTERACTIVE_LAYER_IDS.indexOf(LAYER_IDS.PLACES_LIT) <
        INTERACTIVE_LAYER_IDS.indexOf(LAYER_IDS.PLACES),
    );
  });

  test("nothing lit draws nothing", () => {
    const layers = placesLayers({
      palette: mapPalette("light"),
      kinds: [],
      wantToGo: new Set(),
    });
    assert.deepEqual(layers.lit.filter?.[2], [
      "in",
      ["get", "id"],
      ["literal", []],
    ]);
  });
});

const stop = (id: string, lng: number, lat: number) =>
  ({ id, name: id, location: { coordinates: [lng, lat] } }) as PlaceResult;

describe("planFeatures", () => {
  test("one straight line through the stops in order, and a number on each", () => {
    const fc = planFeatures([
      stop("a", 1, 2),
      stop("b", 3, 4),
      stop("c", 5, 6),
    ]);
    const [line, ...points] = fc.features;
    assert.deepEqual(line?.geometry, {
      type: "LineString",
      coordinates: [
        [1, 2],
        [3, 4],
        [5, 6],
      ],
    });
    assert.deepEqual(
      points.map((p) => p.properties?.n),
      ["1", "2", "3"],
    );
  });

  test("one stop has a number and no line", () => {
    const fc = planFeatures([stop("a", 1, 2)]);
    assert.equal(fc.features.length, 1);
    assert.equal(fc.features[0]?.geometry.type, "Point");
  });
});
