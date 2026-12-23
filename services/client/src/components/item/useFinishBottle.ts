"use client";

import { useCallback, useReducer } from "react";
import { useMutation } from "urql";
import {
  CellarItemRowFragment,
  EmptyCellarItemMutation,
  UpdateCellarItemMutation,
} from "@/lib/api/cellars";
import { readFragment } from "@/lib/api/graphql";
import { unwrapResult } from "@/lib/api/result";
import {
  type FinishDeps,
  type FinishSnapshot,
  type FinishState,
  finishedFrom,
  finishReducer,
  initialFinishState,
  performFinish,
  performRefinish,
  performRestore,
  performUndo,
  type WriteOutcome,
} from "./finish-bottle";
import { useRefreshAfterWrite } from "./parts/pane-refresh";

export type FinishBottle = {
  state: FinishState;
  /** The slider settled on 0%: ask "Finished it?". */
  request: (snapshot: FinishSnapshot) => void;
  /** Finish without asking (the delete dialog's "Mark finished instead"). */
  finishNow: (snapshot: FinishSnapshot) => void;
  confirm: () => void;
  cancel: () => void;
  undo: () => void;
  dismiss: () => void;
  /** "Put back" on a bottle finished earlier (no snapshot left). */
  restore: (
    percentageRemaining: number,
    /** `CellarItem.levelBeforeEmpty`: the level kept through the finish. */
    levelBeforeEmpty?: number | null,
  ) => void;
};

/**
 * N13a's state and writes for one bottle, over `finish-bottle.ts`. Markup
 * lives in `FinishBottleDialogs.tsx` (the N27 sheet and the Undo toast); the
 * shadcn migration kept this hook as it was.
 */
export function useFinishBottle({
  cellarId,
  cellarItemId,
  onUndone,
  refresh,
}: {
  cellarId: string;
  cellarItemId: string;
  /** Undo of the finish went through. */
  onUndone?: () => void;
  /** What a write re-reads, when it is not the page or pane it stands in. */
  refresh?: () => void;
}): FinishBottle {
  const refreshAfterWrite = useRefreshAfterWrite();
  const [state, dispatch] = useReducer(finishReducer, initialFinishState);
  const [, emptyItem] = useMutation(EmptyCellarItemMutation);
  const [, updateItem] = useMutation(UpdateCellarItemMutation);

  const deps: FinishDeps = {
    dispatch,
    empty: async () => {
      const result = unwrapResult(
        (await emptyItem({ cellarId, cellarItemId })).data?.emptyCellarItem,
        "CellarItem",
      );
      if (!result.ok) return { ok: false, message: result.error.message };
      const row = readFragment(CellarItemRowFragment, result.data);
      return { ok: true, ...finishedFrom(row, result.data.levelBeforeEmpty) };
    },
    update: async (input): Promise<WriteOutcome> => {
      const result = unwrapResult(
        (await updateItem({ cellarId, cellarItemId, input })).data
          ?.updateCellarItem,
        "CellarItem",
      );
      return result.ok
        ? { ok: true }
        : { ok: false, message: result.error.message };
    },
    refresh: refresh ?? refreshAfterWrite,
    undone: onUndone,
  };

  const request = useCallback(
    (snapshot: FinishSnapshot) => dispatch({ type: "REQUEST", snapshot }),
    [],
  );

  return {
    state,
    request,
    finishNow: (snapshot) => {
      if (state.phase !== "idle" && state.phase !== "confirming") return;
      dispatch({ type: "FINISH_NOW", snapshot });
      void performFinish(deps);
    },
    confirm: () => {
      if (state.phase !== "confirming") return;
      dispatch({ type: "CONFIRM" });
      void performFinish(deps);
    },
    cancel: () => dispatch({ type: "CANCEL" }),
    undo: () => {
      if (state.phase === "restored") {
        // F-150: Undo of a put back finishes it again.
        dispatch({ type: "UNDO" });
        void performRefinish(deps);
        return;
      }
      if (state.phase !== "finished" && state.phase !== "undoFailed") return;
      dispatch({ type: "UNDO" });
      void performUndo(deps, state);
    },
    dismiss: () => dispatch({ type: "DISMISS" }),
    restore: (percentageRemaining, levelBeforeEmpty) => {
      if (state.phase !== "idle") return;
      dispatch({ type: "RESTORE" });
      void performRestore(deps, percentageRemaining, levelBeforeEmpty);
    },
  };
}
