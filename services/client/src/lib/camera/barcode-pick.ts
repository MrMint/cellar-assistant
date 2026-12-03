/**
 * Which barcode to take when a frame holds several — a shelf, a case, a
 * bottle beside its neighbour: the one nearest the centre of the picture,
 * where the person is pointing, rather than whichever the detector listed
 * first. A code without a box (a detector that gives none) ranks after every
 * boxed one, in the detector's order.
 *
 * Plain module: the detector's results are passed in.
 */

/** As much of a detected barcode as the choice reads. */
export type FoundBarcode = {
  rawValue: string;
  boundingBox?: {
    readonly x: number;
    readonly y: number;
    readonly width: number;
    readonly height: number;
  };
};

/**
 * The code nearest the centre of a `width × height` frame, passing over
 * `ignore` (the code already in hand). `undefined` when nothing is left.
 */
export const pickBarcode = <T extends FoundBarcode>(
  found: readonly T[],
  width: number,
  height: number,
  ignore?: string,
): T | undefined => {
  const cx = width / 2;
  const cy = height / 2;
  let best: T | undefined;
  let bestDistance = Number.POSITIVE_INFINITY;
  for (const code of found) {
    if (code.rawValue === ignore) continue;
    const box = code.boundingBox;
    const distance =
      box === undefined || !Number.isFinite(box.x + box.y)
        ? Number.POSITIVE_INFINITY
        : Math.hypot(box.x + box.width / 2 - cx, box.y + box.height / 2 - cy);
    if (best === undefined || distance < bestDistance) {
      best = code;
      bestDistance = distance;
    }
  }
  return best;
};
