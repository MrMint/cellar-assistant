/**
 * Draws the map's marks (`pin-art.ts` names them) onto a canvas, at twice
 * their CSS size. Synchronous on purpose: MapLibre asks for a missing sprite
 * in `styleimagemissing` and only a sprite added inside that handler is laid
 * out with the tile, so glyphs are `Path2D` strokes, not decoded SVG. A
 * photo pin is drawn first with its glyph standing in for the photo, then
 * redrawn with the photo once it has loaded (`updateImage`, same size).
 */

import { MAP_PIN_SIZE } from "@cellar-assistant/contracts/map-tiles";
import {
  chipWidthFor,
  clusterSprite,
  PHOTO_RANK_TEXT_PX,
  photoChipWidthFor,
  photoSprite,
  placeSprite,
  RANK_TEXT_PX,
  rankSprite,
  SPRITE_PAD_PX,
} from "./mark-size";
import type { MapPalette } from "./palette";
import {
  BOOKMARK_GLYPH,
  PIN_GLYPHS,
  type PinGlyph,
  type PinImage,
} from "./pin-art";

export const PIN_PIXEL_RATIO = 2;

/**
 * CSS sizes of each mark (Map board § Components). They live in contracts
 * (H5-197) because the tile query keeps the marks apart by the same sizes.
 */
export const PIN_SIZE = MAP_PIN_SIZE;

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

function disc(
  ctx: CanvasRenderingContext2D,
  palette: MapPalette,
  cx: number,
  cy: number,
  diameter: number,
  glyph: PinGlyph,
  glyphSize: number,
  edge = true,
): void {
  const r = diameter / 2;
  withShadow(ctx, palette, () => {
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.fillStyle = palette.disc;
    ctx.fill();
  });
  if (edge) {
    ctx.beginPath();
    ctx.arc(cx, cy, r - 0.5, 0, Math.PI * 2);
    ctx.strokeStyle = palette.discEdge;
    ctx.lineWidth = 1;
    ctx.stroke();
  }
  strokeGlyph(ctx, PIN_GLYPHS[glyph], cx, cy, glyphSize, palette.glyph);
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

/** The rank chip's width: its disc, and its "#n" when there is one. */
export function chipWidth(rank: number | null): number {
  return chipWidthFor(textWidth(rankText(rank), RANK_TEXT_PX));
}

/**
 * The ranked place (Map board: "a tag"): the kit rank chip in the band's
 * colour, joined to a raised disc with the kind's glyph.
 */
function drawRank(
  image: Extract<PinImage, { kind: "rank" }>,
  palette: MapPalette,
): Drawn {
  const h = PIN_SIZE.chip;
  const textW = textWidth(rankText(image.rank), RANK_TEXT_PX);
  const w = chipWidthFor(textW);
  const pad = SPRITE_PAD_PX;
  const sprite = rankSprite(textW);
  const { canvas, ctx } = canvasOf(sprite.width, sprite.height);
  withShadow(ctx, palette, () => {
    roundRect(ctx, pad, pad, w, h, 4);
    ctx.fillStyle = palette.band[image.band];
    ctx.fill();
  });
  const discX = pad + 2 + PIN_SIZE.chipDisc / 2;
  disc(
    ctx,
    palette,
    discX,
    pad + h / 2,
    PIN_SIZE.chipDisc,
    image.glyph,
    PIN_SIZE.chipGlyph,
    false,
  );
  const text = rankText(image.rank);
  if (text !== "") {
    ctx.font = font(RANK_TEXT_PX);
    ctx.fillStyle = palette.onBand;
    ctx.textBaseline = "middle";
    ctx.fillText(text, discX + PIN_SIZE.chipDisc / 2 + 4, pad + h / 2 + 0.5);
  }
  return done(canvas, ctx);
}

/**
 * The photo pin: a round photo in a ring of the band's colour, the rank
 * chip under it. The sprite is symmetric about the photo's centre, so the
 * photo sits on the place's coordinate.
 */
function drawPhoto(
  image: Extract<PinImage, { kind: "photo" }>,
  palette: MapPalette,
  photo: CanvasImageSource | null,
): Drawn {
  const { photo: size, photoRing: ring, photoChip: chipH } = PIN_SIZE;
  const text = rankText(image.rank);
  const textW = textWidth(text, PHOTO_RANK_TEXT_PX);
  const chipW = photoChipWidthFor(textW);
  const { width: w, height: h } = photoSprite(textW);
  const { canvas, ctx } = canvasOf(w, h);
  const cx = w / 2;
  const cy = h / 2;
  withShadow(ctx, palette, () => {
    ctx.beginPath();
    ctx.arc(cx, cy, size / 2, 0, Math.PI * 2);
    ctx.fillStyle = palette.band[image.band];
    ctx.fill();
  });
  const inner = size / 2 - ring;
  ctx.save();
  ctx.beginPath();
  ctx.arc(cx, cy, inner, 0, Math.PI * 2);
  ctx.clip();
  ctx.fillStyle = palette.disc;
  ctx.fillRect(cx - inner, cy - inner, inner * 2, inner * 2);
  if (photo) {
    const iw = "naturalWidth" in photo ? photo.naturalWidth : inner * 2;
    const ih = "naturalHeight" in photo ? photo.naturalHeight : inner * 2;
    const scale = Math.max((inner * 2) / iw, (inner * 2) / ih);
    const dw = iw * scale;
    const dh = ih * scale;
    ctx.drawImage(photo, cx - dw / 2, cy - dh / 2, dw, dh);
  } else {
    strokeGlyph(
      ctx,
      PIN_GLYPHS[image.glyph],
      cx,
      cy,
      PIN_SIZE.glyph,
      palette.glyph,
    );
  }
  ctx.restore();
  if (text !== "") {
    const y = cy + size / 2 - 6;
    withShadow(ctx, palette, () => {
      roundRect(ctx, cx - chipW / 2, y, chipW, chipH, 4);
      ctx.fillStyle = palette.band[image.band];
      ctx.fill();
    });
    ctx.font = font(PHOTO_RANK_TEXT_PX);
    ctx.fillStyle = palette.onBand;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(text, cx, y + chipH / 2 + 0.5);
  }
  return done(canvas, ctx);
}

/** A count disc, ringed in its best place's band (neutral when unknown). */
function drawCluster(
  image: Extract<PinImage, { kind: "cluster" }>,
  palette: MapPalette,
): Drawn {
  const size = PIN_SIZE.cluster;
  const pad = SPRITE_PAD_PX;
  const sprite = clusterSprite();
  const { canvas, ctx } = canvasOf(sprite.width, sprite.height);
  const c = pad + size / 2;
  withShadow(ctx, palette, () => {
    ctx.beginPath();
    ctx.arc(c, c, size / 2, 0, Math.PI * 2);
    ctx.fillStyle = palette.disc;
    ctx.fill();
  });
  ctx.beginPath();
  ctx.arc(c, c, size / 2 - PIN_SIZE.clusterRing / 2, 0, Math.PI * 2);
  ctx.strokeStyle =
    image.band === null ? palette.discEdge : palette.band[image.band];
  ctx.lineWidth = PIN_SIZE.clusterRing;
  ctx.stroke();
  if (image.count !== null) {
    ctx.font = font(13);
    ctx.fillStyle = palette.clusterInk;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(String(image.count), c, c + 0.5);
  }
  return done(canvas, ctx);
}

/** X08's badge: a small disc with the bookmark. */
function drawWant(palette: MapPalette): Drawn {
  const size = PIN_SIZE.badge;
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

function drawPlace(
  image: Extract<PinImage, { kind: "place" }>,
  palette: MapPalette,
): Drawn {
  const size = PIN_SIZE.disc;
  const pad = SPRITE_PAD_PX;
  const sprite = placeSprite();
  const { canvas, ctx } = canvasOf(sprite.width, sprite.height);
  disc(
    ctx,
    palette,
    pad + size / 2,
    pad + size / 2,
    size,
    image.glyph,
    PIN_SIZE.glyph,
  );
  return done(canvas, ctx);
}

/** The lit ring's stroke and its gap from the mark, CSS px. */
const LIT_RING = 2.5;
const LIT_MARGIN = 5;

/**
 * A mark lit (Map-desktop `pin-hover`, `plan-select`): the mark as drawn,
 * in an ink ring that follows its shape: a rounded rect round a rank chip, a
 * circle round a disc or a photo. The lit layer draws it a size up.
 */
function drawLit(
  image: Extract<PinImage, { kind: "lit" }>,
  palette: MapPalette,
  photo: CanvasImageSource | null,
): Drawn {
  const mark = drawPin(image.mark, palette, photo);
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
  ctx.strokeStyle = palette.selected;
  ctx.lineWidth = LIT_RING;
  // The ring's centre line, out from the mark's edge.
  const gap = 1 + LIT_RING / 2;
  if (image.mark.kind === "rank") {
    // The chip sits 3 px in from its sprite's edge (`drawRank`).
    const pad = 3;
    roundRect(
      ctx,
      LIT_MARGIN + pad - gap,
      LIT_MARGIN + pad - gap,
      markW - pad * 2 + gap * 2,
      markH - pad * 2 + gap * 2,
      4 + gap,
    );
    ctx.stroke();
  } else {
    const r =
      (image.mark.kind === "photo" ? PIN_SIZE.photo : PIN_SIZE.disc) / 2 + gap;
    ctx.beginPath();
    ctx.arc(LIT_MARGIN + markW / 2, LIT_MARGIN + markH / 2, r, 0, Math.PI * 2);
    ctx.stroke();
  }
  return done(canvas, ctx);
}

/** Draws `image` in `palette`; a photo pin with its photo once it is here. */
export function drawPin(
  image: PinImage,
  palette: MapPalette,
  photo: CanvasImageSource | null = null,
): Drawn {
  switch (image.kind) {
    case "lit":
      return drawLit(image, palette, photo);
    case "place":
      return drawPlace(image, palette);
    case "rank":
      return drawRank(image, palette);
    case "photo":
      return drawPhoto(image, palette, photo);
    case "cluster":
      return drawCluster(image, palette);
    case "want":
      return drawWant(palette);
  }
}
