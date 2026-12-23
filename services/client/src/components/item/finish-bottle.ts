/**
 * Finishing a bottle is deliberate and reversible — roadmap N13a.
 *
 * The remaining slider used to call `emptyCellarItem` the moment it settled
 * on 0%, and the only other way out of a bottle was "Delete item", which also
 * deletes every check-in on it. Now:
 *
 * 1. reaching 0% asks "Finished it?" (`confirming`) — "Not yet" puts the
 *    slider back where it was, "Finished" empties the bottle;
 * 2. once finished, a toast offers **Undo** for five seconds (`finished`),
 *    which is `updateCellarItem(emptyAt: null)`: the server puts back the
 *    level it kept (and `openAt: null` seals one that was never opened);
 * 3. the delete dialog says the check-ins go too, and offers "Mark finished
 *    instead", which goes straight to step 2;
 * 4. after the toast is gone, a finished bottle's page still offers
 *    "Put back" (`restoring`) — the same `updateCellarItem(emptyAt:
 *    null)`, so Undo is not limited to the toast's five seconds.
 *
 * This module is the whole behaviour — a reducer and two commands with their
 * side effects injected — so it is tested without React, and the shadcn
 * migration (D20) swaps only the markup (`FinishBottleDialogs.tsx`) and the
 * thin hook (`useFinishBottle.ts`) that wires it to URQL.
 */

/**
 * The bottle as this page read it before it was finished: only what is shown.
 * Somebody else may have poured since, so Undo restores what the server kept
 * (VJ-1).
 */
export type FinishSnapshot = {
  /** The last *saved* level; the slider may be showing 0 by now. */
  percentageRemaining: number;
  openAt: string | null;
};

/** What `emptyCellarItem`'s answer says the bottle was, for Undo. */
export type FinishedFrom = {
  /** Finishing it is what opened it. */
  sealed: boolean;
  /** It stood at 0% (R-255); absent when it did not, or nobody said. */
  atZero?: true;
};

export type FinishState =
  | { phase: "idle"; error: string | null }
  | { phase: "confirming"; snapshot: FinishSnapshot }
  /** `asked`: it came through "Finished it?", which shows the progress. */
  | { phase: "finishing"; snapshot: FinishSnapshot; asked: boolean }
  | ({ phase: "finished"; snapshot: FinishSnapshot } & FinishedFrom)
  | ({ phase: "undoing"; snapshot: FinishSnapshot } & FinishedFrom)
  /**
   * Undo was refused (or the network dropped it): the bottle is still
   * finished. The toast stays up with the reason and "Try again" — an Undo
   * that fails silently would read as done.
   */
  | ({
      phase: "undoFailed";
      snapshot: FinishSnapshot;
      error: string;
    } & FinishedFrom)
  /** "Put back" on a bottle that was finished earlier. */
  | { phase: "restoring" }
  /** F-150: it is back; the toast ("Back in <cellar>") offers Undo. */
  | { phase: "restored" }
  /** That Undo: finishing it again. */
  | { phase: "refinishing" };

export type FinishEvent =
  /** The slider settled on 0%: ask first. */
  | { type: "REQUEST"; snapshot: FinishSnapshot }
  /** "Mark finished instead" — the user already said so: no question. */
  | { type: "FINISH_NOW"; snapshot: FinishSnapshot }
  | { type: "CANCEL" }
  | { type: "CONFIRM" }
  | ({ type: "FINISHED" } & Partial<FinishedFrom>)
  | { type: "UNDO" }
  | { type: "UNDONE" }
  | { type: "DISMISS" }
  /** "Put back", long after the Undo toast. */
  | { type: "RESTORE" }
  | { type: "RESTORED" }
  | { type: "FAILED"; message: string };

export const initialFinishState: FinishState = { phase: "idle", error: null };

const undoOf = ({ sealed, atZero }: FinishedFrom): FinishedFrom => ({
  sealed,
  ...(atZero === true ? { atZero } : {}),
});

/**
 * Events that do not apply to the current phase are ignored (a second tap on
 * "Finished" while the first is in flight, an Undo after the toast closed).
 */
export function finishReducer(
  state: FinishState,
  event: FinishEvent,
): FinishState {
  switch (event.type) {
    case "REQUEST":
      return state.phase === "idle"
        ? { phase: "confirming", snapshot: event.snapshot }
        : state;
    case "FINISH_NOW":
      return state.phase === "idle" || state.phase === "confirming"
        ? { phase: "finishing", snapshot: event.snapshot, asked: false }
        : state;
    case "CANCEL":
      return state.phase === "confirming" ? initialFinishState : state;
    case "CONFIRM":
      return state.phase === "confirming"
        ? { phase: "finishing", snapshot: state.snapshot, asked: true }
        : state;
    case "FINISHED":
      if (state.phase === "refinishing") return initialFinishState;
      return state.phase === "finishing"
        ? {
            phase: "finished",
            snapshot: state.snapshot,
            sealed: event.sealed === true,
            ...(event.atZero === true ? { atZero: true } : {}),
          }
        : state;
    case "UNDO":
      if (state.phase === "restored") return { phase: "refinishing" };
      return state.phase === "finished" || state.phase === "undoFailed"
        ? {
            phase: "undoing",
            snapshot: state.snapshot,
            ...undoOf(state),
          }
        : state;
    case "UNDONE":
      return state.phase === "undoing" ? initialFinishState : state;
    case "DISMISS":
      return state.phase === "finished" ||
        state.phase === "undoFailed" ||
        state.phase === "restored"
        ? initialFinishState
        : state;
    case "RESTORE":
      return state.phase === "idle" ? { phase: "restoring" } : state;
    case "RESTORED":
      return state.phase === "restoring" ? { phase: "restored" } : state;
    case "FAILED":
      if (
        state.phase === "finishing" ||
        state.phase === "restoring" ||
        state.phase === "refinishing"
      ) {
        return { phase: "idle", error: event.message };
      }
      return state.phase === "undoing"
        ? { ...state, phase: "undoFailed", error: event.message }
        : state;
  }
}

/**
 * Whether finishing it is what opened it, from `emptyCellarItem`'s answer:
 * the server stamps a sealed bottle's `openAt` with the same instant as its
 * `emptyAt` (F-67).
 */
export const openedByFinishing = (finished: {
  openAt?: string | null;
  emptyAt?: string | null;
}): boolean =>
  typeof finished.openAt === "string" && finished.openAt === finished.emptyAt;

/**
 * What Undo needs of `emptyCellarItem`'s answer. The server keeps the level a
 * bottle was finished at, and null says it stood at 0.
 */
export const finishedFrom = (
  finished: Parameters<typeof openedByFinishing>[0],
  levelBeforeEmpty: number | null | undefined,
): FinishedFrom => ({
  sealed: openedByFinishing(finished),
  ...(levelBeforeEmpty === null ? { atZero: true } : {}),
});

/**
 * `UpdateCellarItemInput` for Undo. It names no level: the server puts back
 * the one it kept as the bottle was finished, which a pour on another device
 * may have changed since this page read it (VJ-1). Only 0 is named: the
 * server keeps none for it, and would leave a drop as for Put back (R-255).
 * A bottle that finishing opened is sealed again; an opened one keeps its date.
 */
export const undoFinishInput = ({
  sealed,
  atZero,
}: FinishedFrom): {
  emptyAt: null;
  openAt?: null;
  percentageRemaining?: 0;
} => ({
  emptyAt: null,
  ...(sealed ? { openAt: null } : {}),
  ...(atZero === true ? { percentageRemaining: 0 } : {}),
});

/**
 * `UpdateCellarItemInput` for "Put back". The board puts it back at the level
 * it had before it was finished, else full. `emptyCellarItem` saves the level
 * as 0 and keeps the one before it (`CellarItem.levelBeforeEmpty`, F-150,
 * H-125), so a bottle the read shows at 0 comes back at that kept level, or
 * full when nothing was kept (finished from 0, or before the server kept
 * one); a level the read still carries is put back as it is. The level is
 * always named: the server leaves an unnamed one at 0. Its `openAt` stays:
 * whether it was opened before finishing is not recorded.
 */
export const restoreFinishedInput = (
  percentageRemaining: number,
  levelBeforeEmpty?: number | null,
): { emptyAt: null; percentageRemaining: number } => ({
  emptyAt: null,
  percentageRemaining:
    percentageRemaining > 0 ? percentageRemaining : (levelBeforeEmpty ?? 100),
});

/** A write's outcome, as the commands need it. */
export type WriteOutcome = { ok: true } | { ok: false; message: string };

export type FinishDeps = {
  dispatch: (event: FinishEvent) => void;
  /** `emptyCellarItem`, with `finishedFrom` of its answer. */
  empty: () => Promise<WriteOutcome & Partial<FinishedFrom>>;
  /** `updateCellarItem(input)`. */
  update: (
    input:
      | ReturnType<typeof undoFinishInput>
      | ReturnType<typeof restoreFinishedInput>,
  ) => Promise<WriteOutcome>;
  /** Re-read the page (`router.refresh()`). */
  refresh: () => void;
  /** Undo put it back (R-409). */
  undone?: () => void;
};

/** Run after `CONFIRM` or `FINISH_NOW`: empty the bottle. */
export async function performFinish(deps: FinishDeps): Promise<void> {
  const outcome = await deps.empty();
  if (!outcome.ok) {
    deps.dispatch({ type: "FAILED", message: outcome.message });
    return;
  }
  deps.dispatch({
    type: "FINISHED",
    sealed: outcome.sealed === true,
    ...(outcome.atZero === true ? { atZero: true } : {}),
  });
  deps.refresh();
}

/** Run after `UNDO`: put the bottle back as it was. */
export async function performUndo(
  deps: FinishDeps,
  from: FinishedFrom,
): Promise<void> {
  const outcome = await deps.update(undoFinishInput(from));
  if (!outcome.ok) {
    deps.dispatch({ type: "FAILED", message: outcome.message });
    return;
  }
  deps.dispatch({ type: "UNDONE" });
  deps.undone?.();
  deps.refresh();
}

/** Run after `RESTORE`: put a finished bottle back in the cellar. */
export async function performRestore(
  deps: FinishDeps,
  percentageRemaining: number,
  levelBeforeEmpty?: number | null,
): Promise<void> {
  const outcome = await deps.update(
    restoreFinishedInput(percentageRemaining, levelBeforeEmpty),
  );
  if (!outcome.ok) {
    deps.dispatch({ type: "FAILED", message: outcome.message });
    return;
  }
  deps.dispatch({ type: "RESTORED" });
  deps.refresh();
}

/** Run after `UNDO` of a put back: finish it again. */
export async function performRefinish(deps: FinishDeps): Promise<void> {
  const outcome = await deps.empty();
  if (!outcome.ok) {
    deps.dispatch({ type: "FAILED", message: outcome.message });
    return;
  }
  deps.dispatch({ type: "FINISHED" });
  deps.refresh();
}

/**
 * The Undo toast's line for each phase that shows one (N13a's wording, and
 * the board's "Back in <cellar>" for a put back); null while there is no
 * toast. It stays up `UNDO_TOAST_MS` (`app/notify`).
 */
export function finishToastCopy(
  state: FinishState,
  cellarName?: string,
): string | null {
  switch (state.phase) {
    case "restored":
      return `Back in ${cellarName === undefined || cellarName === "" ? "the cellar" : cellarName}`;
    case "refinishing":
      return "Finishing it again…";
    case "finished":
      return "Finished. Moved out of the cellar.";
    case "undoing":
      return "Putting it back…";
    case "undoFailed":
      return `Couldn't undo: ${state.error}`;
    case "idle":
    case "confirming":
    case "finishing":
    case "restoring":
      return null;
  }
}
