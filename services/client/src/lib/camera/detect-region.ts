import { fitWithin } from "./library-image.ts";

/**
 * The longest side a frame is decoded at for a barcode (px). The shutter
 * may ask the camera for 4K; the reader does not need it — an EAN-13
 * across a fifth of a 1280 px picture is still ~2.7 px a module — and a
 * 12 MP copy every 250 ms is ~48 MB of canvas churn on a phone.
 */
export const DETECT_MAX_SIDE = 1280;

/**
 * The longest side of the shutter's photo (px). Above the old 1920 for small
 * label print, below a 12 MP sensor's 4032 so the JPEG stays a few MB.
 */
export const CAPTURE_MAX_SIDE = 3072;

export type DetectRect = {
  /** Source rectangle on the video frame. */
  sx: number;
  sy: number;
  sw: number;
  sh: number;
  /** Size it is drawn at for the reader. */
  dw: number;
  dh: number;
};

/**
 * Where on the frame the reader looks, and at what size: the centre band
 * (70 % × 30 %, the scanner's drawn frame) or the whole picture, scaled to
 * fit {@link DETECT_MAX_SIDE}.
 */
export const detectRect = (
  width: number,
  height: number,
  region: "band" | "full",
  maxSide: number = DETECT_MAX_SIDE,
): DetectRect => {
  const full = region === "full";
  const sx = full ? 0 : Math.round(width * 0.15);
  const sy = full ? 0 : Math.round(height * 0.35);
  const sw = full ? width : Math.round(width * 0.7);
  const sh = full ? height : Math.round(height * 0.3);
  const { width: dw, height: dh } = fitWithin(sw, sh, maxSide);
  return { sx, sy, sw, sh, dw, dh };
};
