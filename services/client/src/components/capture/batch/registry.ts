/**
 * The app's batches (module scope, like `captureDrafts`), so a run outlives
 * the dialog that showed it: Home's drop starts it, the dialog shows it, Done
 * ends it. A drop into the same cellar while it runs joins it. One run per
 * cellar (F-19): a drop for another cellar makes that run the current one,
 * and the first comes back when its cellar is dropped into again or the
 * current one is done, so nothing it holds files out of sight.
 */
import { holdPage } from "@/components/common/OnboardingWizard/left-photo";
import {
  type CaptureDeps,
  type CaptureQueue,
  type CaptureRow,
  createCaptureQueue,
} from "./captures";

/** Unended runs by cellar, the current one last. */
const runs = new Map<string, CaptureQueue>();
let current: CaptureQueue | null = null;
const listeners = new Set<() => void>();

const changed = () =>
  listeners.forEach((listener) => {
    listener();
  });

/** On its way: still to be sent, or read. */
export const isGoing = ({ status }: CaptureRow): boolean =>
  status === "waiting" || status === "reading";

/** Photos held nowhere but here: the browser asks before it closes them. */
const holdUnsent = (queue: CaptureQueue) => {
  if (typeof window === "undefined") return;
  let release: (() => void) | undefined;
  queue.subscribe(() => {
    const unsent = queue
      .snapshot()
      .rows.some(
        (row) => isGoing(row) && row.sent !== true && row.kept !== true,
      );
    if (unsent) release ??= holdPage();
    else {
      release?.();
      release = undefined;
    }
  });
};

/**
 * MC-captures: read `files` into `cellarId`, as one run. Returns the run,
 * which may be the one already going into that cellar.
 */
export function startCaptures(
  files: readonly File[],
  cellarId: string,
  deps: CaptureDeps,
): CaptureQueue {
  let run = runs.get(cellarId);
  if (run === undefined) {
    run = createCaptureQueue(cellarId, deps);
    holdUnsent(run);
  }
  // Last in the map is the current run.
  runs.delete(cellarId);
  runs.set(cellarId, run);
  if (current !== run) {
    current = run;
    changed();
  }
  run.add(files);
  return run;
}

/** The run going now, if any. */
export const currentCaptures = (): CaptureQueue | null => current;

/** Done: the run is over here; reads still going finish into To finish. */
export function endCaptures(queue?: CaptureQueue): void {
  const ended = queue ?? current;
  if (ended === null || runs.get(ended.cellarId) !== ended) return;
  runs.delete(ended.cellarId);
  const latest = Array.from(runs.values()).at(-1) ?? null;
  if (latest === current) return;
  current = latest;
  changed();
}

export function subscribeCaptures(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}
