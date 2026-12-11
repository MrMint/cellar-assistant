/**
 * Draws the map's marks (`pin-art.ts` names them) onto a canvas, at twice
 * their CSS size (Map board § mapperf, "Sizes"; `mark-size.ts` holds them).
 * Synchronous on purpose: MapLibre asks for a missing sprite in its
 * missing-image resolver and only a sprite added inside it is laid out with
 * the tile, so glyphs are `Path2D` strokes, not decoded SVG.
 */

import {
  abbreviateCount,
  CHIP_EDGE_PX,
  CHIP_H_PX,
  CHIP_LEFT_PX,
  CHIP_TOP_PX,
  CLUSTER_RIM_PX,
  CLUSTER_RING_PX,
  chipWidthFor,
  clusterCountPx,
  clusterDiameter,
  clusterSide,
  digitsOf,
  type Extent,
  MARK_HIT_PX,
  MINE_DISC_PX,
  MINE_EDGE_PX,
  MINE_GAP_PX,
  MINE_GLYPH_PX,
  MINE_RING_PX,
  mineExtentFor,
  PIN_DISC_PX,
  PIN_GLYPH_PX,
  PIN_RIM_PX,
  pinExtent,
  RANK_TEXT_PX,
  sizeOf,
} from "./mark-size";
import type { MapPalette } from "./palette";
import {
  BOOKMARK_GLYPH,
  DOT_GLYPH_DIAMETER,
  type MarkImage,
  PIN_GLYPHS,
  type PinGlyph,
  type PinImage,
} from "./pin-art";

export const PIN_PIXEL_RATIO = 2;

/** The want-to-try badge's size. */
const BADGE_PX = 14;

type Drawn = { width: number; height: number; data: Uint8ClampedArray };

const font = (px: number): string => {
  const family =
    typeof document === "undefined"
      ? "sans-serif"
      : getComputedStyle(document.body).fontFamily || "sans-serif";
  return `600 ${px}px ${family}`;
};

function canvasOf(
  width: number,
  height: number,
): { canvas: HTMLCanvasElement; ctx: CanvasRenderingContext2D } {
  const canvas = document.createElement("canvas");
  canvas.width = Math.ceil(width * PIN_PIXEL_RATIO);
  canvas.height = Math.ceil(height * PIN_PIXEL_RATIO);
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("A 2D canvas is not available");
  ctx.scale(PIN_PIXEL_RATIO, PIN_PIXEL_RATIO);
  return { canvas, ctx };
}

function done(canvas: HTMLCanvasElement, ctx: CanvasRenderingContext2D): Drawn {
  const { width, height } = canvas;
  return { width, height, data: ctx.getImageData(0, 0, width, height).data };
}

function strokeGlyph(
  ctx: CanvasRenderingContext2D,
  paths: readonly string[],
  cx: number,
  cy: number,
  size: number,
  colour: string,
): void {
  ctx.save();
  ctx.translate(cx - size / 2, cy - size / 2);
  ctx.scale(size / 24, size / 24);
  ctx.strokeStyle = colour;
  ctx.lineWidth = 2;
  ctx.lineCap = "round";
  ctx.lineJoin = "round";
  for (const d of paths) ctx.stroke(new Path2D(d));
  ctx.restore();
}

/** A kind's glyph: its strokes, or the other kind's filled dot. */
function kindGlyph(
  ctx: CanvasRenderingContext2D,
  glyph: PinGlyph,
  cx: number,
  cy: number,
  size: number,
  colour: string,
): void {
  const paths: readonly string[] = PIN_GLYPHS[glyph];
  if (paths.length > 0) {
    strokeGlyph(ctx, paths, cx, cy, size, colour);
    return;
  }
  ctx.beginPath();
  ctx.arc(cx, cy, (DOT_GLYPH_DIAMETER / 24) * (size / 2), 0, Math.PI * 2);
  ctx.fillStyle = colour;
  ctx.fill();
}

function circle(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  r: number,
  colour: string,
): void {
  ctx.beginPath();
  ctx.arc(cx, cy, r, 0, Math.PI * 2);
  ctx.fillStyle = colour;
  ctx.fill();
}

function withShadow(
  ctx: CanvasRenderingContext2D,
  palette: MapPalette,
  draw: () => void,
): void {
  ctx.save();
  ctx.shadowColor = palette.shadow;
  ctx.shadowBlur = 3;
  ctx.shadowOffsetY = 1;
  draw();
  ctx.restore();
}

function roundRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
): void {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

/** "#12", or "" without a rank. */
const rankText = (rank: number | null): string =>
  rank === null ? "" : `#${rank}`;

function textWidth(text: string, px: number): number {
  if (text === "") return 0;
  const { ctx } = canvasOf(1, 1);
  ctx.font = font(px);
  return Math.ceil(ctx.measureText(text).width);
}

/** The rank chip's width as drawn: its "#n" measured, 0 without a rank. */
export function chipWidth(rank: number | null): number {
  return chipWidthFor(textWidth(rankText(rank), RANK_TEXT_PX));
}

/** A K3 pin (L19): a kind disc with its glyph in `onKind`, a paper rim. */
function drawPlace(
  image: Extract<PinImage, { kind: "place" }>,
  palette: MapPalette,
): Drawn {
  const e = pinExtent();
  const { width, height } = sizeOf(e);
  const { canvas, ctx } = canvasOf(width, height);
  const cx = e.left;
  const cy = e.up;
  withShadow(ctx, palette, () =>
    circle(ctx, cx, cy, PIN_DISC_PX / 2 + PIN_RIM_PX, palette.rim),
  );
  circle(ctx, cx, cy, PIN_DISC_PX / 2, palette.kind[image.glyph]);
  kindGlyph(ctx, image.glyph, cx, cy, PIN_GLYPH_PX, palette.onKind);
  return done(canvas, ctx);
}

/** The sprite's extent for your place: `mark-size` sizes it by the rank's digits. */
export const mineSpriteExtent = (rank: number | null): Extent =>
  mineExtentFor(digitsOf(rank));

/**
 * Your place (L19, A169): a kind disc, a paper gap, a 4 px ring in its
 * band's colour (`ink-2` at band 0) with an outer edge, and its rank chip up
 * and to the right. The sprite is off-centre; the layer's `icon-offset`
 * puts the disc on the point.
 */
function drawRank(
  image: Extract<PinImage, { kind: "rank" }>,
  palette: MapPalette,
): Drawn {
  const e = mineSpriteExtent(image.rank);
  const { width, height } = sizeOf(e);
  const { canvas, ctx } = canvasOf(width, height);
  const cx = e.left;
  const cy = e.up;
  const band = image.band === 0 ? null : palette.band[image.band];
  const band0 = band === null;
  const ring = band ?? palette.band0Ring;
  const outer = MARK_HIT_PX / 2;
  withShadow(ctx, palette, () => circle(ctx, cx, cy, outer, palette.ringEdge));
  circle(ctx, cx, cy, outer - MINE_EDGE_PX, ring);
  circle(ctx, cx, cy, outer - MINE_EDGE_PX - MINE_RING_PX, palette.rim);
  circle(
    ctx,
    cx,
    cy,
    Math.min(
      MINE_DISC_PX / 2,
      outer - MINE_EDGE_PX - MINE_RING_PX - MINE_GAP_PX,
    ),
    palette.kind[image.glyph],
  );
  kindGlyph(ctx, image.glyph, cx, cy, MINE_GLYPH_PX, palette.onKind);
  const text = rankText(image.rank);
  if (text !== "") {
    const x = cx + CHIP_LEFT_PX;
    const y = cy - CHIP_TOP_PX;
    // The sprite is sized by the bound; never draw past it.
    const w = Math.min(
      chipWidthFor(textWidth(text, RANK_TEXT_PX)),
      e.left + e.right - x - CHIP_EDGE_PX,
    );
    const r = CHIP_H_PX / 2;
    roundRect(
      ctx,
      x - CHIP_EDGE_PX,
      y - CHIP_EDGE_PX,
      w + CHIP_EDGE_PX * 2,
      CHIP_H_PX + CHIP_EDGE_PX * 2,
      r + CHIP_EDGE_PX,
    );
    ctx.fillStyle = band0 ? palette.band0ChipEdge : palette.ringEdge;
    ctx.fill();
    roundRect(ctx, x, y, w, CHIP_H_PX, r);
    ctx.fillStyle = band ?? palette.band0Chip;
    ctx.fill();
    ctx.font = font(RANK_TEXT_PX);
    ctx.fillStyle = band0 ? palette.band0ChipInk : palette.onBand;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(text, x + w / 2, y + CHIP_H_PX / 2 + 0.5);
  }
  return done(canvas, ctx);
}

/**
 * A cluster (L18): a neutral bubble sized by log(count), a paper rim, an
 * inset ring, the count abbreviated inside so it never clips (W-P5).
 */
function drawCluster(
  image: Extract<PinImage, { kind: "cluster" }>,
  palette: MapPalette,
): Drawn {
  const count = image.count ?? 1;
  const side = clusterSide(count);
  const d = clusterDiameter(count);
  const { canvas, ctx } = canvasOf(side, side);
  const c = side / 2;
  withShadow(ctx, palette, () =>
    circle(ctx, c, c, d / 2 + CLUSTER_RIM_PX, palette.rim),
  );
  circle(ctx, c, c, d / 2, palette.clusterFill);
  ctx.beginPath();
  ctx.arc(c, c, d / 2 - CLUSTER_RING_PX / 2, 0, Math.PI * 2);
  ctx.strokeStyle = palette.clusterRing;
  ctx.lineWidth = CLUSTER_RING_PX;
  ctx.stroke();
  if (image.count !== null) {
    ctx.font = font(clusterCountPx(d));
    ctx.fillStyle = palette.clusterInk;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(abbreviateCount(image.count), c, c + 0.5);
  }
  return done(canvas, ctx);
}

/** X08's badge: a small disc with the bookmark. */
function drawWant(palette: MapPalette): Drawn {
  const size = BADGE_PX;
  const { canvas, ctx } = canvasOf(size, size);
  const c = size / 2;
  ctx.beginPath();
  ctx.arc(c, c, c - 0.5, 0, Math.PI * 2);
  ctx.fillStyle = palette.badgeBody;
  ctx.fill();
  ctx.strokeStyle = palette.badgeInk;
  ctx.lineWidth = 1;
  ctx.stroke();
  strokeGlyph(ctx, BOOKMARK_GLYPH, c, c, 9, palette.badgeInk);
  return done(canvas, ctx);
}

/** The lit ring's stroke and its gap from the mark, CSS px. */
const LIT_RING = 2.5;
const LIT_MARGIN = 5;

/** Where a mark's disc sits in its sprite, and how far its drawing reaches. */
const discOf = (mark: MarkImage): { cx: number; cy: number; r: number } => {
  if (mark.kind === "rank") {
    const e = mineSpriteExtent(mark.rank);
    return { cx: e.left, cy: e.up, r: MARK_HIT_PX / 2 };
  }
  const e = pinExtent();
  return { cx: e.left, cy: e.up, r: PIN_DISC_PX / 2 + PIN_RIM_PX };
};

/**
 * A mark lit (Map-desktop `pin-hover`, `plan-select`; Map board "Selected"):
 * the mark as drawn, in a 2.5 px ink ring outside its edge. The lit layer
 * draws it a size up. The margin is the same on every side, so the sprite
 * keeps its mark's centre (and its `icon-offset`).
 */
function drawLit(
  image: Extract<PinImage, { kind: "lit" }>,
  palette: MapPalette,
): Drawn {
  const mark = drawPin(image.mark, palette);
  const markW = mark.width / PIN_PIXEL_RATIO;
  const markH = mark.height / PIN_PIXEL_RATIO;
  const { canvas, ctx } = canvasOf(
    markW + LIT_MARGIN * 2,
    markH + LIT_MARGIN * 2,
  );
  ctx.putImageData(
    new ImageData(new Uint8ClampedArray(mark.data), mark.width, mark.height),
    LIT_MARGIN * PIN_PIXEL_RATIO,
    LIT_MARGIN * PIN_PIXEL_RATIO,
  );
  const { cx, cy, r } = discOf(image.mark);
  ctx.strokeStyle = palette.selected;
  ctx.lineWidth = LIT_RING;
  ctx.beginPath();
  ctx.arc(LIT_MARGIN + cx, LIT_MARGIN + cy, r + LIT_RING / 2, 0, Math.PI * 2);
  ctx.stroke();
  return done(canvas, ctx);
}

/** Draws `image` in `palette`. */
export function drawPin(image: PinImage, palette: MapPalette): Drawn {
  switch (image.kind) {
    case "lit":
      return drawLit(image, palette);
    case "place":
      return drawPlace(image, palette);
    case "rank":
      return drawRank(image, palette);
    case "cluster":
      return drawCluster(image, palette);
    case "want":
      return drawWant(palette);
  }
}
