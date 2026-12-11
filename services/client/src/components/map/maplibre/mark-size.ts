/**
 * The CSS size of every sprite the map draws (`pin-draw.ts` draws them at
 * these sizes), and the label offsets derived from them.
 *
 * MapLibre puts each mark's whole sprite in the collision index, grown by
 * `icon-padding`, and a name's box, grown by `text-padding`, is dropped if it
 * touches any box already there, its own mark's included. A name offset by a
 * literal that is smaller than its sprite is therefore never drawn: measured
 * 2026-12-10, 1.5 em (18 px) beside a 34 px sprite drew 0 names at z17 for
 * 34 pins (mapperf plan § Why). So the offsets here are computed from the
 * sprites, per anchor, and `mark-size.test.ts` fails if any leaves a name's
 * box on its own mark.
 */

import {
  MAP_PHOTO_CHIP_FOOT_PX,
  MAP_PIN_SIZE,
} from "@cellar-assistant/contracts/map-tiles";
import type { ExpressionSpecification } from "maplibre-gl";

/** Transparent margin round a disc, chip or cluster sprite (its shadow). */
export const SPRITE_PAD_PX = 3;

/** The names' text size. */
export const LABEL_TEXT_PX = 12;
/** `text-padding` on every name layer. */
export const LABEL_PADDING_PX = 2;
/** `icon-padding` on every mark layer in the collision index. */
export const MARK_PADDING_PX = 2;
/** Daylight between a mark's padded box and its name's. */
export const LABEL_GAP_PX = 1;

/** The rank chip's "#n" size, and the photo chip's. */
export const RANK_TEXT_PX = 13;
export const PHOTO_RANK_TEXT_PX = 12;

/**
 * An upper bound on one character of "#n" in the semibold label face, in
 * ems. Inter's digits and "#" run about 0.6 em; the label offsets size a
 * chip by this bound, since the worker cannot measure text.
 */
export const RANK_CHAR_EM_BOUND = 0.75;

export type SpriteSize = { readonly width: number; readonly height: number };

/** The rank chip (no sprite margin) for a "#n" `textWidth` px wide. */
export const chipWidthFor = (textWidth: number): number =>
  2 + MAP_PIN_SIZE.chipDisc + (textWidth > 0 ? 4 + textWidth + 7 : 2);

/** The photo pin's rank chip for a "#n" `textWidth` px wide; 0 without. */
export const photoChipWidthFor = (textWidth: number): number =>
  textWidth > 0 ? textWidth + 12 : 0;

export const placeSprite = (): SpriteSize => {
  const side = MAP_PIN_SIZE.disc + SPRITE_PAD_PX * 2;
  return { width: side, height: side };
};

export const clusterSprite = (): SpriteSize => {
  const side = MAP_PIN_SIZE.cluster + SPRITE_PAD_PX * 2;
  return { width: side, height: side };
};

export const rankSprite = (textWidth: number): SpriteSize => ({
  width: chipWidthFor(textWidth) + SPRITE_PAD_PX * 2,
  height: MAP_PIN_SIZE.chip + SPRITE_PAD_PX * 2,
});

/** Centred on the photo: the chip's foot is mirrored above it. */
export const photoSprite = (textWidth: number): SpriteSize => ({
  width:
    Math.max(MAP_PIN_SIZE.photo, photoChipWidthFor(textWidth)) +
    SPRITE_PAD_PX * 2,
  height: MAP_PIN_SIZE.photo + MAP_PHOTO_CHIP_FOOT_PX * 2 + SPRITE_PAD_PX * 2,
});

/** The bound on "#n"'s width for a rank of `digits` digits (0: no rank). */
export const rankTextBound = (digits: number, px: number): number =>
  digits === 0 ? 0 : Math.ceil((digits + 1) * RANK_CHAR_EM_BOUND * px);

/** The anchors a name tries, best first. */
export const LABEL_ANCHORS = ["right", "left", "top", "bottom"] as const;
export type LabelAnchor = (typeof LABEL_ANCHORS)[number];

/** How far a name's near edge sits from the mark's centre, px, on one axis. */
export const labelClearancePx = (halfExtent: number): number =>
  halfExtent + MARK_PADDING_PX + LABEL_PADDING_PX + LABEL_GAP_PX;

const em = (px: number): number => Math.ceil((px / LABEL_TEXT_PX) * 100) / 100;

/**
 * `text-variable-anchor-offset` for a sprite: each anchor's offset in ems,
 * clearing the sprite's half-width beside it and its half-height above and
 * below. ("right" anchors the name's right edge: the name is on the left.)
 */
export function labelAnchorOffsets(
  sprite: SpriteSize,
): (LabelAnchor | [number, number])[] {
  const x = em(labelClearancePx(sprite.width / 2));
  const y = em(labelClearancePx(sprite.height / 2));
  const offsets: Record<LabelAnchor, [number, number]> = {
    right: [-x, 0],
    left: [x, 0],
    top: [0, y],
    bottom: [0, -y],
  };
  return LABEL_ANCHORS.flatMap((anchor) => [anchor, offsets[anchor]]);
}

/** The most rank digits the offsets size for apart; more use the last. */
export const RANK_DIGIT_STEPS = [0, 1, 2, 3, 4] as const;

/**
 * Offsets by rank digit count: `["match", digits, 0, …, 1, …, …]`, the last
 * step also the fallback for longer ranks.
 */
function byDigits(
  digits: ExpressionSpecification,
  sprite: (digits: number) => SpriteSize,
): ExpressionSpecification {
  const last = RANK_DIGIT_STEPS[RANK_DIGIT_STEPS.length - 1] ?? 0;
  const cases = RANK_DIGIT_STEPS.slice(0, -1).flatMap((n) => [
    n,
    ["literal", labelAnchorOffsets(sprite(n))],
  ]);
  return [
    "match",
    digits,
    ...cases,
    ["literal", labelAnchorOffsets(sprite(Math.max(last, 5)))],
  ] as unknown as ExpressionSpecification;
}

export const rankSpriteBound = (digits: number): SpriteSize =>
  rankSprite(rankTextBound(digits, RANK_TEXT_PX));
export const photoSpriteBound = (digits: number): SpriteSize =>
  photoSprite(rankTextBound(digits, PHOTO_RANK_TEXT_PX));

/**
 * A `places` feature's name offsets, by the mark it draws
 * (`placeImageExpression`): a photo pin, a rank chip as wide as its "#n", or
 * the plain disc.
 */
export function placeLabelOffsetExpression(): ExpressionSpecification {
  const band: ExpressionSpecification = ["coalesce", ["get", "band"], 0];
  const ranked: ExpressionSpecification = [">=", band, 1];
  const digits: ExpressionSpecification = [
    "case",
    ["has", "rank"],
    ["length", ["to-string", ["get", "rank"]]],
    0,
  ];
  return [
    "case",
    ["all", ranked, ["has", "photoId"]],
    byDigits(digits, photoSpriteBound),
    ranked,
    byDigits(digits, rankSpriteBound),
    ["literal", labelAnchorOffsets(placeSprite())],
  ] as ExpressionSpecification;
}

/** A cluster's name offsets: every cluster disc is the same size. */
export function clusterLabelOffsets(): ExpressionSpecification {
  return [
    "literal",
    labelAnchorOffsets(clusterSprite()),
  ] as unknown as ExpressionSpecification;
}
