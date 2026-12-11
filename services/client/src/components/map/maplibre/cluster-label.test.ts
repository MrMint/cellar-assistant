/**
 * Map board § Components (F-144, mapperf P5): a cluster is named by its best
 * place, with how many more it holds, and drawn in that place's band. The
 * tile stream adds `name` and `band` to cluster features; these fixture
 * features stand in for its tiles until it merges.
 */
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { mapPalette } from "./palette";
import {
  CLUSTER_LABEL,
  clusterImageExpression,
  parsePinImage,
} from "./pin-art";
import { placesLayers } from "./places-layers";
import { evaluateStyle } from "./style-eval";

const layers = placesLayers({
  palette: mapPalette("dark"),
  kinds: [],
  wantToGo: new Set(),
});

describe("cluster names", () => {
  test("a cluster with a best place reads its name and +N more", () => {
    const feature = { count: 13, name: "Saint Agnes", band: 4 };
    assert.equal(
      evaluateStyle(CLUSTER_LABEL, feature),
      "Saint Agnes\n+12 more",
    );
    assert.equal(
      evaluateStyle(layers.clusterLabels.layout?.["text-field"], feature),
      "Saint Agnes\n+12 more",
    );
  });

  test("a ranked best place carries its rank", () => {
    const feature = { count: 3, name: "Saint Agnes", band: 5, rank: 2 };
    assert.equal(
      evaluateStyle(CLUSTER_LABEL, feature),
      "Saint Agnes\n#2 · +2 more",
    );
  });

  test("a cluster with no name says nothing beside its disc", () => {
    assert.equal(evaluateStyle(CLUSTER_LABEL, { count: 40 }), "");
  });

  test("the disc is ringed in the best place's band, neutral without one", () => {
    const named = String(
      evaluateStyle(clusterImageExpression(), { count: 13, band: 4 }),
    );
    assert.deepEqual(parsePinImage(named), {
      kind: "cluster",
      band: 4,
      count: 13,
    });
    const plain = String(
      evaluateStyle(clusterImageExpression(), { count: 40 }),
    );
    assert.deepEqual(parsePinImage(plain), {
      kind: "cluster",
      band: null,
      count: 40,
    });
  });
});
