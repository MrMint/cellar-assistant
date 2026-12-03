/**
 * Auto-shutter (off by default; Settings' "Take the photo after a barcode"):
 * once a barcode is read, the label is photographed by itself when the
 * picture has been **steady** and **fine** (`frame-quality.ts`: not dark,
 * no glare, not blurred) for a moment. Each sample is compared with the one
 * before: a hand still moving changes the picture between them.
 *
 * Plain module: the samples are passed in, so it is tested on synthetic
 * frames (`steady-shot.test.ts`).
 */
import { checkFrame, type FramePixels } from "./frame-quality.ts";

export const STEADY_SHOT = {
  /** How often the picture is sampled while waiting (ms). */
  intervalMs: 200,
  /**
   * Mean absolute luma change between two samples (0–255) below which the
   * picture is steady. Sensor noise alone is ~1–2; a slow drift of the hand
   * is 6 and up.
   */
  motionMax: 4,
  /** Steady, fine samples in a row before the shot: ~0.6 s at 200 ms. */
  streak: 3,
} as const;

/** Mean absolute luma difference of two samples; `Infinity` if sizes differ. */
export const frameMotion = (a: FramePixels, b: FramePixels): number => {
  if (a.width !== b.width || a.height !== b.height) {
    return Number.POSITIVE_INFINITY;
  }
  const count = a.width * a.height;
  if (count === 0) return 0;
  let sum = 0;
  for (let p = 0; p < count * 4; p += 4) {
    const la =
      0.299 * (a.data[p] ?? 0) +
      0.587 * (a.data[p + 1] ?? 0) +
      0.114 * (a.data[p + 2] ?? 0);
    const lb =
      0.299 * (b.data[p] ?? 0) +
      0.587 * (b.data[p + 1] ?? 0) +
      0.114 * (b.data[p + 2] ?? 0);
    sum += Math.abs(la - lb);
  }
  return sum / count;
};

export type SteadyState = { previous: FramePixels | null; run: number };

export const initialSteady: SteadyState = { previous: null, run: 0 };

/** The next state, and whether to take the shot now. */
export const nextSteady = (
  state: SteadyState,
  sample: FramePixels,
  settings: typeof STEADY_SHOT = STEADY_SHOT,
): { state: SteadyState; fire: boolean } => {
  const steady =
    state.previous !== null &&
    frameMotion(state.previous, sample) < settings.motionMax;
  const fine = steady && checkFrame(sample).problem === null;
  const run = fine ? state.run + 1 : 0;
  const fire = run >= settings.streak;
  return { state: { previous: sample, run: fire ? 0 : run }, fire };
};
