/**
 * The app's batches (module scope, like `captureDrafts`), so a run outlives
 * the dialog that showed it: Home's drop starts it, the dialog shows it, Done
 * ends it, unless it stops with photos unsent (LB53). A drop into the same
 * cellar while it runs joins it. One run per cellar (F-19): a drop for another
 * cellar makes that run the current one, and the first comes back when its
 * cellar is dropped into again or the current one is done, so nothing it holds
 * files out of sight.
 */
import { holdPage } from "@/components/common/OnboardingWizard/left-photo";
import { onForgetKeptDrafts } from "@/lib/drafts/use-kept-draft";
import {
  CHECKED_IN,
  type CaptureDeps,
  type CaptureQueue,
  type CaptureRow,
  type CaptureSnapshot,
  createCaptureQueue,
} from "./captures";

/** Unended runs, the current one last. */
let runs: readonly CaptureQueue[] = [];
/** Runs with photos still going, ended or not. */
const going = new Set<CaptureQueue>();
/** Each run's rows that were settled when Add was last opened. */
const settledBefore = new WeakMap<CaptureQueue, Set<string>>();
const listeners = new Set<() => void>();

const setRuns = (next: readonly CaptureQueue[]) => {
  runs = next;
  listeners.forEach((listener) => {
    listener();
  });
};

/** On its way: still to be sent, or read. */
export const isGoing = ({ status }: CaptureRow): boolean =>
  status === "waiting" || status === "reading";

/** Held nowhere but here. */
export const isUnsent = (row: CaptureRow): boolean =>
  isGoing(row) && row.sent !== true && row.kept !== true;

/** Stopped, with every read it had under way settled. */
export const hasStopped = ({ rows, stopped }: CaptureSnapshot): boolean =>
  stopped !== null && !rows.some((row) => row.status === "reading");

/**
 * While photos are held nowhere but here, the browser asks before it closes
 * them. A run that stops after Done with some of those comes back (LB53),
 * behind a run going now, so what is asked about can be seen and sent.
 */
const watchRun = (queue: CaptureQueue) => {
  let release: (() => void) | undefined;
  queue.subscribe(() => {
    const snapshot = queue.snapshot();
    const { rows, over } = snapshot;
    // Sent again, an earlier photo is this sitting's.
    const before = settledBefore.get(queue);
    for (const row of rows) if (isGoing(row)) before?.delete(row.id);
    if (over !== true && rows.some(isGoing)) going.add(queue);
    else going.delete(queue);
    if (over !== true && rows.some(isUnsent)) {
      if (typeof window !== "undefined") release ??= holdPage();
      if (hasStopped(snapshot) && !runs.includes(queue)) {
        setRuns([queue, ...runs]);
      }
    } else {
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
  let run = runs.findLast((one) => one.cellarId === cellarId);
  if (run === undefined) {
    run = createCaptureQueue(cellarId, deps);
    watchRun(run);
  }
  if (currentCaptures() !== run) {
    setRuns([...runs.filter((one) => one !== run), run]);
  }
  run.add(files);
  return run;
}

/** The run going now, if any. */
export const currentCaptures = (): CaptureQueue | null => runs.at(-1) ?? null;

/**
 * A run that stopped with photos unsent, made the current one so that Add can
 * show it (R-595); none while the current run is still going.
 */
export function showStopped(): CaptureQueue | null {
  const now = currentCaptures()?.snapshot();
  if (now?.rows.some(isGoing) && !hasStopped(now)) return null;
  const run = runs.findLast((one) => {
    const snapshot = one.snapshot();
    return hasStopped(snapshot) && snapshot.rows.some(isUnsent);
  });
  if (run === undefined) return null;
  if (run !== currentCaptures()) {
    setRuns([...runs.filter((one) => one !== run), run]);
  }
  return run;
}

/** Every unended run, the current one last. */
export const unendedCaptures = (): readonly CaptureQueue[] => runs;

/**
 * R-619: Add is opened. A run closed with X takes more photos later, and what
 * is said of it then is of those alone ({@link sittingRows}).
 */
export const beginSitting = (): void => {
  for (const queue of runs) {
    const settled = queue.snapshot().rows.filter((row) => !isGoing(row));
    settledBefore.set(queue, new Set(settled.map((row) => row.id)));
  }
};

/** The rows sent, or still going, since Add was last opened. */
export const sittingRows = (queue: CaptureQueue): readonly CaptureRow[] => {
  const before = settledBefore.get(queue);
  return queue.snapshot().rows.filter((row) => before?.has(row.id) !== true);
};

/**
 * R-621: checked in on the draft's own page or on To finish. The server
 * doesn't say so of a draft: only that it is finished.
 */
export const settleCheckedIn = (onboardingId: string): void => {
  for (const queue of runs) {
    for (const row of queue.snapshot().rows) {
      if (row.onboardingId === onboardingId)
        queue.settle(row.id, { status: "over", reason: CHECKED_IN });
    }
  }
};

/** Done: the run is over here; reads still going finish into To finish. */
export function endCaptures(queue = currentCaptures()): void {
  if (queue === null || !runs.includes(queue)) return;
  setRuns(runs.filter((one) => one !== queue));
}

/** Signed out: nobody is left to send them, and they are not the next one's. */
onForgetKeptDrafts(() => {
  const all = new Set([...runs, ...going]);
  setRuns([]);
  for (const queue of all) queue.drop();
});

export function subscribeCaptures(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}
