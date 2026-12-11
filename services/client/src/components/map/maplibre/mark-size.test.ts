/**
 * A name is drawn only if its box, grown by `text-padding`, clears its own
 * mark's sprite, grown by `icon-padding` (MapLibre's collision index). These
 * tests derive that from the sprite sizes `pin-draw.ts` draws at, for every
 * mark and anchor, so a sprite change cannot silently hide every name again
 * (mapperf plan § Why: 1.5 em beside a 34 px sprite drew 0 names at z17).
 */
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import {
  clusterLabelOffsets,
  clusterSprite,
  LABEL_ANCHORS,
  LABEL_PADDING_PX,
  LABEL_TEXT_PX,
  type LabelAnchor,
  labelAnchorOffsets,
  MARK_PADDING_PX,
  photoSprite,
  photoSpriteBound,
  placeLabelOffsetExpression,
  placeSprite,
  RANK_DIGIT_STEPS,
  rankSprite,
  rankSpriteBound,
  rankTextBound,
  type SpriteSize,
} from "./mark-size";
import { mapPalette } from "./palette";
import { placesLayers } from "./places-layers";
import { evaluateStyle } from "./style-eval";

type Offsets = readonly (LabelAnchor | readonly [number, number])[];

const offsetOf = (offsets: Offsets, anchor: LabelAnchor): [number, number] => {
  const i = offsets.indexOf(anchor);
  const value = offsets[i + 1];
  assert.ok(Array.isArray(value), `no offset for ${anchor}`);
  return value as [number, number];
};

/**
 * The gap, px, between a name's padded box and its mark's padded box on the
 * anchor's axis: negative means the name overlaps its own mark and is never
 * drawn.
 */
function clearance(
  sprite: SpriteSize,
  offsets: Offsets,
  anchor: LabelAnchor,
): number {
  const [x, y] = offsetOf(offsets, anchor);
  const horizontal = anchor === "left" || anchor === "right";
  const nameEdge = Math.abs(horizontal ? x : y) * LABEL_TEXT_PX;
  const half = (horizontal ? sprite.width : sprite.height) / 2;
  return nameEdge - LABEL_PADDING_PX - (half + MARK_PADDING_PX);
}

const assertClears = (sprite: SpriteSize, offsets: Offsets, what: string) => {
  for (const anchor of LABEL_ANCHORS) {
    const gap = clearance(sprite, offsets, anchor);
    assert.ok(
      gap > 0,
      `${what}: a name at "${anchor}" overlaps its own mark by ${-gap} px`,
    );
  }
};

describe("label offsets clear their own mark", () => {
  test("the checker catches the measured fault: 1.5 em beside a plain pin", () => {
    const old = LABEL_ANCHORS.flatMap((a) => [
      a,
      a === "left" || a === "right" ? [1.5, 0] : [0, 1.5],
    ]) as Offsets;
    assert.ok(clearance(placeSprite(), old, "left") <= 0);
  });

  test("plain pin, cluster", () => {
    assertClears(placeSprite(), labelAnchorOffsets(placeSprite()), "pin");
    assertClears(
      clusterSprite(),
      labelAnchorOffsets(clusterSprite()),
      "cluster",
    );
  });

  for (const digits of [0, 1, 2, 3, 4, 5]) {
    test(`rank chip and photo pin, ${digits}-digit rank`, () => {
      assertClears(
        rankSpriteBound(digits),
        labelAnchorOffsets(rankSpriteBound(digits)),
        "rank",
      );
      assertClears(
        photoSpriteBound(digits),
        labelAnchorOffsets(photoSpriteBound(digits)),
        "photo",
      );
    });
  }

  test("the bound covers a chip as wide as Inter draws its digits", () => {
    // Inter SemiBold's figures and "#" are under 0.65 em.
    for (const digits of [1, 2, 3, 4]) {
      const drawn = Math.ceil((digits + 1) * 0.65 * 13);
      assert.ok(rankTextBound(digits, 13) >= drawn);
      assert.ok(
        rankSprite(rankTextBound(digits, 13)).width >= rankSprite(drawn).width,
      );
      assert.ok(
        photoSprite(rankTextBound(digits, 12)).width >=
          photoSprite(drawn).width,
      );
    }
  });
});

describe("the layers use the derived offsets", () => {
  const layers = placesLayers({
    palette: mapPalette("dark"),
    kinds: [],
    wantToGo: new Set(),
  });
  const placeOffsets = (props: Record<string, unknown>) =>
    evaluateStyle(
      layers.placeLabels.layout?.["text-variable-anchor-offset"],
      props,
    ) as Offsets;

  test("a plain place, a ranked place, a photo pin", () => {
    assertClears(placeSprite(), placeOffsets({ name: "A" }), "pin layer");
    for (const rank of [1, 12, 123, 4567, 98765]) {
      const digits = String(rank).length;
      assertClears(
        rankSpriteBound(digits),
        placeOffsets({ band: 3, rank }),
        `rank #${rank}`,
      );
      assertClears(
        photoSpriteBound(digits),
        placeOffsets({ band: 3, rank, photoId: "p" }),
        `photo #${rank}`,
      );
    }
    assertClears(
      rankSpriteBound(0),
      placeOffsets({ band: 2 }),
      "rank, no number",
    );
  });

  test("a cluster", () => {
    assertClears(
      clusterSprite(),
      evaluateStyle(clusterLabelOffsets(), {}) as Offsets,
      "cluster layer",
    );
    assert.deepEqual(
      layers.clusterLabels.layout?.["text-variable-anchor-offset"],
      clusterLabelOffsets(),
    );
  });

  test("the marks pad their collision boxes by the padding the offsets assume", () => {
    assert.deepEqual(layers.places.layout?.["icon-padding"], [MARK_PADDING_PX]);
    assert.deepEqual(layers.clusters.layout?.["icon-padding"], [
      MARK_PADDING_PX,
    ]);
    assert.equal(layers.placeLabels.layout?.["text-padding"], LABEL_PADDING_PX);
    assert.equal(
      layers.clusterLabels.layout?.["text-padding"],
      LABEL_PADDING_PX,
    );
    assert.equal(layers.placeLabels.layout?.["text-size"], LABEL_TEXT_PX);
  });

  test("every rank-digit step is sized", () => {
    assert.ok(RANK_DIGIT_STEPS.length >= 4);
    assert.ok(placeLabelOffsetExpression());
  });
});
