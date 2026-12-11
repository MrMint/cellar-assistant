/**
 * The marks' sizes (Map board § mapperf, "Sizes"; F-14, F-17, F-25): every
 * mark's button is at least 44 × 44, your place's sprite takes in its chip
 * with the disc still on its point, a cluster's count never clips, and a
 * name's box clears its own mark's sprite for every anchor (MapLibre drops a
 * name that touches its own mark: mapperf plan § Why).
 */
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import {
  abbreviateCount,
  CHIP_LEFT_PX,
  CHIP_TOP_PX,
  CLUSTER_RING_PX,
  chipWidthFor,
  clusterCountPx,
  clusterDiameter,
  clusterExtent,
  clusterLabelOffsets,
  clusterSide,
  type Extent,
  iconOffsetOf,
  LABEL_ANCHORS,
  LABEL_PADDING_PX,
  LABEL_TEXT_PX,
  type LabelAnchor,
  labelAnchorOffsets,
  MARK_HIT_PX,
  MARK_PADDING_PX,
  mineExtentFor,
  mineIconOffsetExpression,
  mineLabelOffsetExpression,
  pinExtent,
  RANK_DIGIT_STEPS,
  RANK_TEXT_PX,
  rankTextBound,
  sizeOf,
} from "./mark-size";
import { mapPalette } from "./palette";
import { placesLayers } from "./places-layers";
import { evaluateStyle } from "./style-eval";

type Offsets = (LabelAnchor | [number, number])[];

/** The anchor's offset in px. */
const offsetOf = (offsets: Offsets, anchor: LabelAnchor): [number, number] => {
  const i = offsets.indexOf(anchor);
  const value = offsets[i + 1];
  assert.ok(Array.isArray(value), anchor);
  return [value[0] * LABEL_TEXT_PX, value[1] * LABEL_TEXT_PX];
};

/**
 * True when a name of `w` × `h` px, at `anchor` with `offsets`, keeps its
 * padded box off the padded sprite `e` (point at 0, 0; y down).
 */
function clears(
  e: Extent,
  offsets: Offsets,
  anchor: LabelAnchor,
  w = 60,
  h = 15,
) {
  const [ox, oy] = offsetOf(offsets, anchor);
  const box =
    anchor === "left"
      ? { x0: ox, x1: ox + w, y0: oy - h / 2, y1: oy + h / 2 }
      : anchor === "right"
        ? { x0: ox - w, x1: ox, y0: oy - h / 2, y1: oy + h / 2 }
        : anchor === "top"
          ? { x0: ox - w / 2, x1: ox + w / 2, y0: oy, y1: oy + h }
          : { x0: ox - w / 2, x1: ox + w / 2, y0: oy - h, y1: oy };
  const p = LABEL_PADDING_PX + MARK_PADDING_PX;
  const sprite = { x0: -e.left, x1: e.right, y0: -e.up, y1: e.down };
  return (
    box.x0 - p >= sprite.x1 ||
    box.x1 + p <= sprite.x0 ||
    box.y0 - p >= sprite.y1 ||
    box.y1 + p <= sprite.y0
  );
}

describe("every mark is a 44 px button (F-17)", () => {
  test("a pin's sprite is the 44 box, centred", () => {
    assert.deepEqual(sizeOf(pinExtent()), { width: 44, height: 44 });
    assert.deepEqual(iconOffsetOf(pinExtent()), [0, 0]);
  });

  test("your place's sprite holds the 44 disc box and its chip", () => {
    for (const digits of RANK_DIGIT_STEPS) {
      const e = mineExtentFor(digits);
      for (const side of [e.left, e.right, e.up, e.down]) {
        assert.ok(side >= MARK_HIT_PX / 2, `${digits} digits`);
      }
      if (digits === 0) continue;
      const chip = chipWidthFor(rankTextBound(digits));
      assert.ok(chip >= 16);
      assert.ok(e.right >= CHIP_LEFT_PX + chip, `${digits}: chip in`);
      assert.ok(e.up >= CHIP_TOP_PX, `${digits}: chip top in`);
    }
  });

  test("icon-offset puts your place's disc on its point", () => {
    for (const digits of RANK_DIGIT_STEPS) {
      const e = mineExtentFor(digits);
      const [ox, oy] = iconOffsetOf(e);
      const { width, height } = sizeOf(e);
      // MapLibre centres the sprite on point + offset; the disc is left, up in.
      assert.equal(ox - width / 2 + e.left, 0);
      assert.equal(oy - height / 2 + e.up, 0);
      const rank = digits === 0 ? {} : { rank: 10 ** (digits - 1), band: 3 };
      assert.deepEqual(
        evaluateStyle(mineIconOffsetExpression(), rank),
        iconOffsetOf(e),
      );
    }
  });

  test("a cluster is never under 44, at most 80 + its rim", () => {
    for (const n of [2, 5, 19, 20, 100, 1000, 274_000, 1_200_000, 7_173_575]) {
      assert.ok(clusterSide(n) >= 44, String(n));
      assert.ok(clusterDiameter(n) <= 80, String(n));
    }
    assert.equal(clusterDiameter(1000), 55);
    assert.equal(clusterDiameter(1_200_000), 80);
  });
});

describe("a cluster's count never clips (W-P5)", () => {
  test("abbreviated as the board writes it", () => {
    const cases: [number, string][] = [
      [7, "7"],
      [999, "999"],
      [1000, "1k"],
      [1240, "1.2k"],
      [9999, "9.9k"],
      [27_400, "27k"],
      [274_000, "274k"],
      [999_999, "999k"],
      [1_000_000, "1M"],
      [1_200_000, "1.2M"],
      [7_173_575, "7.1M"],
    ];
    for (const [n, text] of cases) assert.equal(abbreviateCount(n), text);
  });

  test("the count fits inside the ring at every size", () => {
    // Inter semibold: digits, "k", "M" and "." at most 0.72 em.
    for (let n = 2; n <= 10_000_000; n = Math.ceil(n * 1.07)) {
      const d = clusterDiameter(n);
      const text = abbreviateCount(n);
      const width = text.length * 0.72 * clusterCountPx(d);
      assert.ok(width <= d - CLUSTER_RING_PX * 2 - 4, `${n}: ${text} in ${d}`);
    }
  });
});

describe("a name clears its own mark (mapperf plan § Why)", () => {
  test("the checker catches a name inside its mark", () => {
    const tight: Offsets = [
      "left",
      [1, 0],
      "right",
      [-1, 0],
      "top",
      [0, 1],
      "bottom",
      [0, -1],
    ];
    assert.equal(clears(pinExtent(), tight, "left"), false);
  });

  test("a pin, your place at every rank width, and every cluster size", () => {
    const marks: [string, Extent][] = [
      ["pin", pinExtent()],
      ...RANK_DIGIT_STEPS.map((d): [string, Extent] => [
        `mine ${d}`,
        mineExtentFor(d),
      ]),
      ...[2, 20, 100, 5000, 1_200_000].map((n): [string, Extent] => [
        `cluster ${n}`,
        clusterExtent(n),
      ]),
    ];
    for (const [name, e] of marks) {
      const offsets = labelAnchorOffsets(e);
      for (const anchor of LABEL_ANCHORS) {
        assert.ok(clears(e, offsets, anchor), `${name} ${anchor}`);
        // A5 / A167: 5 px clear of the box, no further.
        const [ox, oy] = offsetOf(offsets, anchor);
        const reach = Math.max(Math.abs(ox), Math.abs(oy));
        const side =
          anchor === "left"
            ? e.right
            : anchor === "right"
              ? e.left
              : anchor === "top"
                ? e.down
                : e.up;
        assert.ok(reach - side <= 6, `${name} ${anchor} near`);
      }
    }
  });

  test("the style picks the offsets for the mark it draws", () => {
    for (const digits of RANK_DIGIT_STEPS.slice(1)) {
      assert.deepEqual(
        evaluateStyle(mineLabelOffsetExpression(), {
          band: 2,
          rank: 10 ** (digits - 1),
        }),
        labelAnchorOffsets(mineExtentFor(digits)),
      );
    }
    for (const n of [1, 2, 19, 20, 21, 22, 50, 999, 12_000, 1_200_000]) {
      assert.deepEqual(
        evaluateStyle(clusterLabelOffsets(), { count: n }),
        labelAnchorOffsets(clusterExtent(n)),
        String(n),
      );
    }
  });

  test("the layers pad by what the offsets assume", () => {
    const layers = placesLayers({
      palette: mapPalette("dark"),
      kinds: [],
      wantToGo: new Set(),
    });
    for (const layer of [
      layers.places,
      layers.placesFull,
      layers.mine,
      layers.clusters,
    ]) {
      assert.deepEqual(
        layer.layout?.["icon-padding"],
        [MARK_PADDING_PX],
        layer.id,
      );
    }
    for (const layer of [
      layers.places,
      layers.placesFull,
      layers.placeLabels,
      layers.clusterLabels,
    ]) {
      assert.equal(layer.layout?.["text-padding"], LABEL_PADDING_PX, layer.id);
      assert.equal(layer.layout?.["text-size"], LABEL_TEXT_PX, layer.id);
    }
    assert.ok(RANK_TEXT_PX === 11);
  });
});
