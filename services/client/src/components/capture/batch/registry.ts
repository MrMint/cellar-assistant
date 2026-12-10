/**
 * The app's one current batch (module scope, like `captureDrafts`), so a run
 * outlives the dialog that showed it: Home's drop starts it, the dialog shows
 * it, Done ends it. A drop into the same cellar while it runs joins it.
 */
import {
  type CaptureDeps,
  type CaptureQueue,
  createCaptureQueue,
} from "./captures";

let current: CaptureQueue | null = null;
const listeners = new Set<() => void>();

const changed = () =>
  listeners.forEach((listener) => {
    listener();
  });

/**
 * MC-captures: read `files` into `cellarId`, as one run. Returns the run,
 * which may be the one already going into that cellar.
 */
export function startCaptures(
  files: readonly File[],
  cellarId: string,
  deps: CaptureDeps,
): CaptureQueue {
  if (current === null || current.cellarId !== cellarId) {
    current = createCaptureQueue(cellarId, deps);
    changed();
  }
  current.add(files);
  return current;
}

/** The run going now, if any. */
export const currentCaptures = (): CaptureQueue | null => current;

/** Done: the run is over here; reads still going finish into To finish. */
export function endCaptures(queue?: CaptureQueue): void {
  if (current === null || (queue !== undefined && queue !== current)) return;
  current = null;
  changed();
}

export function subscribeCaptures(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}
