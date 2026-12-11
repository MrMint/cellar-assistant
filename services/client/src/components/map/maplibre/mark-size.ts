/**
 * The CSS size of every sprite the map draws (`pin-draw.ts` draws them at
 * these sizes), and the label offsets derived from them (Map board
 * § mapperf, "Sizes").
 *
 * Every mark's button is 44 × 44 on its point (F-17): that is the sprite,
 * so it is the hit area and the collision box, and a pin is drawn smaller
 * inside it. Your place's sprite also takes in its rank chip, up and to the
 * right of the disc, so the sprite is off-centre and `icon-offset` puts the
 * disc back on the point.
 *
 * MapLibre drops a name whose box touches any box already placed, its own
 * mark's included, so the offsets here are computed from the sprites, per
 * anchor, and `mark-size.test.ts` fails if any leaves a name on its mark.
 */

import type { ExpressionSpecification } from "maplibre-gl";

/** Every mark's button, its hit area and collision box (F-17, A167). */
export const MARK_HIT_PX = 44;
const HALF = MARK_HIT_PX / 2;

/** K3 pin: a 32 px kind disc, an 18 px glyph, a 2 px rim (36 px seen). */
export const PIN_DISC_PX = 32;
export const PIN_GLYPH_PX = 18;
export const PIN_RIM_PX = 2;

/**
 * Your place: a 30 px kind disc, a 17 px glyph, a 1.5 px paper gap, a 4 px
 * band ring and a 1.5 px outer edge (44 px seen).
 */
export const MINE_DISC_PX = 30;
export const MINE_GLYPH_PX = 17;
export const MINE_GAP_PX = 1.5;
export const MINE_RING_PX = 4;
export const MINE_EDGE_PX = 1.5;

/**
 * The rank chip: a 16 px pill at least 16 wide, 4 px sides, its left 10 px
 * right of the disc's centre and its top 26 px above it, a 1.5 px edge.
 */
export const CHIP_H_PX = 16;
export const CHIP_MIN_W_PX = 16;
export const CHIP_SIDE_PX = 4;
export const CHIP_LEFT_PX = 10;
export const CHIP_TOP_PX = 26;
export const CHIP_EDGE_PX = 1.5;
/** "#n" in `t-micro` 600. */
export const RANK_TEXT_PX = 11;

/** A dot: 6 px in the kind colour, a 1 px paper rim (8 px seen). */
export const DOT_RADIUS_PX = 3;
export const DOT_RIM_PX = 1;
/** A tap opens the nearest place within this of it (dots are not buttons). */
export const DOT_TAP_PX = 22;

/** A cluster's inset ring and its paper rim. */
export const CLUSTER_RING_PX = 2.5;
export const CLUSTER_RIM_PX = 2;
export const CLUSTER_MAX_PX = 80;

/** The names' text size (`t-pin`). */
export const LABEL_TEXT_PX = 12;
/** `text-padding` on every name. */
export const LABEL_PADDING_PX = 2;
/** `icon-padding` on every mark: none, the sprite is already the 44 box. */
export const MARK_PADDING_PX = 0;
/** A name sits this far clear of its mark's box (A167: 5 px). */
export const LABEL_CLEAR_PX = 5;

/**
 * An upper bound on one character of "#n" in the semibold face, in ems.
 * Inter's digits and "#" run about 0.6 em; offsets and sprites size a chip
 * by this bound, since the worker cannot measure text.
 */
export const RANK_CHAR_EM_BOUND = 0.75;

export type SpriteSize = { readonly width: number; readonly height: number };

/** A sprite's extent from the mark's point: left, right, up, down. */
export type Extent = {
  readonly left: number;
  readonly right: number;
  readonly up: number;
  readonly down: number;
};

export const sizeOf = (e: Extent): SpriteSize => ({
  width: e.left + e.right,
  height: e.up + e.down,
});

/** A K3 pin: the 44 box, centred. */
export const pinExtent = (): Extent => ({
  left: HALF,
  right: HALF,
  up: HALF,
  down: HALF,
});

/** The bound on "#n"'s width for a rank of `digits` digits (0: no rank). */
export const rankTextBound = (digits: number): number =>
  digits === 0
    ? 0
    : Math.ceil((digits + 1) * RANK_CHAR_EM_BOUND * RANK_TEXT_PX);

/** The rank chip's width for a "#n" `textWidth` px wide; 0 without a rank. */
export const chipWidthFor = (textWidth: number): number =>
  textWidth <= 0
    ? 0
    : Math.max(CHIP_MIN_W_PX, Math.ceil(textWidth) + CHIP_SIDE_PX * 2);

/** Your place: the 44 box, grown up and right to hold its chip. */
export const mineExtent = (chipWidth: number): Extent =>
  chipWidth <= 0
    ? pinExtent()
    : {
        left: HALF,
        right: Math.max(
          HALF,
          Math.ceil(CHIP_LEFT_PX + chipWidth + CHIP_EDGE_PX),
        ),
        up: Math.max(HALF, Math.ceil(CHIP_TOP_PX + CHIP_EDGE_PX)),
        down: HALF,
      };

/** Your place's sprite for a rank of `digits` digits, by the bound. */
export const mineExtentFor = (digits: number): Extent =>
  mineExtent(chipWidthFor(rankTextBound(digits)));

/**
 * `icon-offset` that puts the disc of an off-centre sprite on the point:
 * MapLibre centres the sprite there, and the disc sits `left`, `up` in.
 */
export const iconOffsetOf = (e: Extent): [number, number] => [
  (e.right - e.left) / 2,
  (e.down - e.up) / 2,
];

/** A cluster bubble's diameter (L18): `min(80, round(28 + 9·log10 n))`. */
export const clusterDiameter = (count: number): number =>
  Math.min(CLUSTER_MAX_PX, Math.round(28 + 9 * Math.log10(Math.max(1, count))));

/** A cluster's sprite: the bubble and its rim, never under the 44 box. */
export const clusterSide = (count: number): number =>
  Math.max(MARK_HIT_PX, clusterDiameter(count) + CLUSTER_RIM_PX * 2);

export const clusterExtent = (count: number): Extent => {
  const half = clusterSide(count) / 2;
  return { left: half, right: half, up: half, down: half };
};

/** The count's text size: 13, 15 or 17 px as the bubble is under 44, 60 or larger. */
export const clusterCountPx = (diameter: number): number =>
  diameter < 44 ? 13 : diameter < 60 ? 15 : 17;

/**
 * A count abbreviated so it never clips (W-P5): `274`, `1.2k`, `27k`,
 * `274k`, `1M`, `1.2M`. Rounded down, so it never says more than there is;
 * one decimal under ten of a unit, none from ten.
 */
export function abbreviateCount(n: number): string {
  if (!Number.isFinite(n) || n < 1000)
    return String(Math.max(0, Math.floor(n)));
  const [unit, value] = n < 1e6 ? ["k", n / 1e3] : ["M", n / 1e6];
  if (value >= 10) return `${Math.floor(value)}${unit}`;
  const tenths = Math.floor(value * 10);
  return `${tenths % 10 === 0 ? tenths / 10 : (tenths / 10).toFixed(1)}${unit}`;
}

/** The anchors a name tries, best first: right of the mark, left, under, over. */
export const LABEL_ANCHORS = ["left", "right", "top", "bottom"] as const;
export type LabelAnchor = (typeof LABEL_ANCHORS)[number];

/**
 * How far a name's near edge sits from the mark's point, `extent` being the
 * sprite's reach on that side. Its padded box clears the mark's by
 * `LABEL_CLEAR_PX - LABEL_PADDING_PX - MARK_PADDING_PX`.
 */
export const labelClearancePx = (extent: number): number =>
  extent + LABEL_CLEAR_PX;

const em = (px: number): number => Math.ceil((px / LABEL_TEXT_PX) * 100) / 100;

/**
 * `text-variable-anchor-offset` for a sprite: each anchor's offset in ems,
 * clearing the sprite's extent on that side. ("left" anchors the name's left
 * edge: the name is on the right.)
 */
export function labelAnchorOffsets(
  e: Extent,
): (LabelAnchor | [number, number])[] {
  const offsets: Record<LabelAnchor, [number, number]> = {
    left: [em(labelClearancePx(e.right)), 0],
    right: [-em(labelClearancePx(e.left)), 0],
    top: [0, em(labelClearancePx(e.down))],
    bottom: [0, -em(labelClearancePx(e.up))],
  };
  return LABEL_ANCHORS.flatMap((anchor) => [anchor, offsets[anchor]]);
}

/** The most rank digits the sprites size for apart; more use the last. */
export const RANK_DIGIT_STEPS = [0, 1, 2, 3, 4] as const;

/** A rank's digit count for sizing: 0 with no rank, at most the last step. */
export const digitsOf = (rank: number | null): number =>
  rank === null
    ? 0
    : Math.min(
        String(rank).length,
        RANK_DIGIT_STEPS[RANK_DIGIT_STEPS.length - 1] ?? 4,
      );

const DIGITS: ExpressionSpecification = [
  "case",
  ["has", "rank"],
  ["length", ["to-string", ["get", "rank"]]],
  0,
];

function byDigits(value: (digits: number) => unknown): ExpressionSpecification {
  const cases = RANK_DIGIT_STEPS.slice(0, -1).flatMap((n) => [
    n,
    ["literal", value(n)],
  ]);
  const last = RANK_DIGIT_STEPS[RANK_DIGIT_STEPS.length - 1] ?? 4;
  return [
    "match",
    DIGITS,
    ...cases,
    ["literal", value(last)],
  ] as unknown as ExpressionSpecification;
}

/** Your place's `icon-offset`, by its rank's digits. */
export function mineIconOffsetExpression(): ExpressionSpecification {
  return byDigits((d) => iconOffsetOf(mineExtentFor(d)));
}

/** Your place's name offsets, by its rank's digits. */
export function mineLabelOffsetExpression(): ExpressionSpecification {
  return byDigits((d) => labelAnchorOffsets(mineExtentFor(d)));
}

/** A K3 pin's name offsets. */
export function placeLabelOffsets(): ExpressionSpecification {
  return [
    "literal",
    labelAnchorOffsets(pinExtent()),
  ] as unknown as ExpressionSpecification;
}

/**
 * The smallest count whose bubble is `diameter` across: where
 * `round(28 + 9·log10 n)` first reaches it.
 */
const countForDiameter = (diameter: number): number =>
  Math.ceil(10 ** ((diameter - 0.5 - 28) / 9) - 1e-9);

/**
 * A cluster's name offsets by its count: a `step` over every count where
 * the sprite grows past the 44 box.
 */
export function clusterLabelOffsets(): ExpressionSpecification {
  const steps: [number, ReturnType<typeof labelAnchorOffsets>][] = [];
  let previous = clusterSide(1);
  for (let d = 29; d <= CLUSTER_MAX_PX; d++) {
    const n = countForDiameter(d);
    const side = clusterSide(n);
    if (side === previous) continue;
    previous = side;
    steps.push([n, labelAnchorOffsets(clusterExtent(n))]);
  }
  const count: ExpressionSpecification = ["coalesce", ["get", "count"], 1];
  // Biggest first: the first threshold the count reaches.
  const out: unknown[] = ["case"];
  for (const [n, offsets] of steps.reverse()) {
    out.push([">=", count, n], ["literal", offsets]);
  }
  out.push(["literal", labelAnchorOffsets(clusterExtent(1))]);
  return out as ExpressionSpecification;
}
