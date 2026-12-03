/**
 * A cheap look at a camera frame before it is sent for an AI read: is it
 * blurred, too dark, or washed out by glare? A label or menu read costs a
 * model call and a few seconds; a photo that was never going to read is
 * cheaper to retake than to send.
 *
 * The check is a **hint, never a gate**: the camera shows what it found and
 * the person retakes or sends anyway.
 *
 * Plain module: no React, no DOM. It takes RGBA pixels (an `ImageData`, or
 * anything shaped like one) from a copy already scaled down to
 * {@link QUALITY_SAMPLE_SIDE} on its longest side — the browser's own
 * `drawImage` does the scaling, which is far cheaper than any loop here.
 */

/**
 * The longest side the frame is scaled to before it is measured (px). A
 * third of a 1920 px frame: small enough to measure in about a millisecond,
 * large enough that a shake of a few pixels at full size still shows (at
 * 320 px a 6 px smear shrinks to one pixel and reads as sharp).
 */
export const QUALITY_SAMPLE_SIDE = 640;

/**
 * Where a frame stops being fine. Measured on a {@link QUALITY_SAMPLE_SIDE}
 * copy, luma 0–255. First values, to be tuned on the owner's phones: they
 * err towards saying nothing, since a wrong hint costs a tap and a missed
 * one costs only what sending did before.
 */
export const QUALITY_THRESHOLDS = {
  /** Mean luma below this is too dark to read. */
  darkMeanLuma: 45,
  /** A pixel at or above this luma is clipped (blown out). */
  clippedLuma: 250,
  /** More than this share of clipped pixels is glare. */
  glareShare: 0.1,
  /** Laplacian variance below this is blurred (shake or missed focus). */
  blurVariance: 40,
} as const;

/** As much of an `ImageData` as the check reads. */
export type FramePixels = {
  readonly data: ArrayLike<number>;
  readonly width: number;
  readonly height: number;
};

export type FrameMeasures = {
  /** Mean luma, 0–255. */
  meanLuma: number;
  /** Share of pixels at or above `clippedLuma`, 0–1. */
  clippedShare: number;
  /** Variance of the 4-neighbour Laplacian of luma: higher is sharper. */
  sharpness: number;
};

/** What is wrong with the frame, most actionable first; `null` when fine. */
export type FrameProblem = "dark" | "glare" | "blur";

export type FrameVerdict = FrameMeasures & { problem: FrameProblem | null };

/** Rec. 601 luma of each pixel, in a flat array the size of the frame. */
const lumaOf = (pixels: FramePixels): Float32Array => {
  const { data, width, height } = pixels;
  const count = width * height;
  const luma = new Float32Array(count);
  for (let i = 0, p = 0; i < count; i += 1, p += 4) {
    luma[i] =
      0.299 * (data[p] ?? 0) +
      0.587 * (data[p + 1] ?? 0) +
      0.114 * (data[p + 2] ?? 0);
  }
  return luma;
};

/** The three measures of a frame. A frame smaller than 3×3 measures as flat. */
export const measureFrame = (
  pixels: FramePixels,
  clippedLuma: number = QUALITY_THRESHOLDS.clippedLuma,
): FrameMeasures => {
  const { width, height } = pixels;
  const count = width * height;
  if (count === 0) return { meanLuma: 0, clippedShare: 0, sharpness: 0 };
  const luma = lumaOf(pixels);

  let sum = 0;
  let clipped = 0;
  for (let i = 0; i < count; i += 1) {
    const value = luma[i] ?? 0;
    sum += value;
    if (value >= clippedLuma) clipped += 1;
  }

  // Laplacian over the interior: 4·centre − up − down − left − right.
  let lapSum = 0;
  let lapSumSq = 0;
  let lapCount = 0;
  for (let y = 1; y < height - 1; y += 1) {
    const row = y * width;
    for (let x = 1; x < width - 1; x += 1) {
      const i = row + x;
      const lap =
        4 * (luma[i] ?? 0) -
        (luma[i - 1] ?? 0) -
        (luma[i + 1] ?? 0) -
        (luma[i - width] ?? 0) -
        (luma[i + width] ?? 0);
      lapSum += lap;
      lapSumSq += lap * lap;
      lapCount += 1;
    }
  }
  const lapMean = lapCount === 0 ? 0 : lapSum / lapCount;
  const sharpness =
    lapCount === 0 ? 0 : Math.max(0, lapSumSq / lapCount - lapMean * lapMean);

  return { meanLuma: sum / count, clippedShare: clipped / count, sharpness };
};

/**
 * The frame's verdict. Darkness is named before glare and blur because a
 * dark frame is also a soft one, and the light is the fix for both.
 */
export const checkFrame = (
  pixels: FramePixels,
  thresholds: typeof QUALITY_THRESHOLDS = QUALITY_THRESHOLDS,
): FrameVerdict => {
  const measures = measureFrame(pixels, thresholds.clippedLuma);
  const problem: FrameProblem | null =
    measures.meanLuma < thresholds.darkMeanLuma
      ? "dark"
      : measures.clippedShare > thresholds.glareShare
        ? "glare"
        : measures.sharpness < thresholds.blurVariance
          ? "blur"
          : null;
  return { ...measures, problem };
};

/** What the camera says about a problem. */
export const frameHint = (
  problem: FrameProblem,
  options: { torch?: boolean; subject?: "bottle" | "page" } = {},
): string => {
  switch (problem) {
    case "dark":
      return options.torch === true
        ? "Too dark — try the light"
        : "Too dark — find more light";
    case "glare":
      return options.subject === "page"
        ? "Glare — tilt the page"
        : "Glare — tilt the bottle";
    case "blur":
      return "Hold steady";
  }
};

/** The side of the live picture's light sample (px): a mean needs no detail. */
export const LIGHT_SAMPLE_SIDE = 48;

/** Mean luma alone, for the live light meter: no Laplacian. */
export const meanLuma = (pixels: FramePixels): number => {
  const { data, width, height } = pixels;
  const count = width * height;
  if (count === 0) return 0;
  let sum = 0;
  for (let p = 0; p < count * 4; p += 4) {
    sum +=
      0.299 * (data[p] ?? 0) +
      0.587 * (data[p + 1] ?? 0) +
      0.114 * (data[p + 2] ?? 0);
  }
  return sum / count;
};

/**
 * The live picture's darkness, with hysteresis so the torch hint does not
 * flicker: `streak` samples in a row below `darkMeanLuma` turn it dark, and
 * as many above `lightMeanLuma` turn it back.
 */
export type LightState = { dark: boolean; run: number };

export const LIGHT_METER = {
  darkMeanLuma: QUALITY_THRESHOLDS.darkMeanLuma,
  lightMeanLuma: 60,
  streak: 2,
} as const;

export const nextLight = (
  state: LightState,
  luma: number,
  meter: typeof LIGHT_METER = LIGHT_METER,
): LightState => {
  const against = state.dark
    ? luma > meter.lightMeanLuma
    : luma < meter.darkMeanLuma;
  if (!against) return state.run === 0 ? state : { dark: state.dark, run: 0 };
  const run = state.run + 1;
  return run >= meter.streak
    ? { dark: !state.dark, run: 0 }
    : { ...state, run };
};
