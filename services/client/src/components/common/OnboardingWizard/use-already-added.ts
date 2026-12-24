import { useClient } from "urql";
import { notify, UNDO_TOAST_MS } from "@/components/app/notify";
import {
  takenBackWords,
  useTakeBack,
} from "@/components/capture/import/take-back";
import { undoneWords } from "@/components/capture/which-one/add-batch";
import { readsSoon } from "@/components/capture/which-one/read-soon";
import { useUndoAdd } from "@/components/capture/which-one/use-undo-add";
import {
  type AlreadyAddedError,
  closedDraft,
  readDraftNow,
  UNREACHED,
} from "./draft-bottles";

/**
 * WM-1: which bottles of a draft are in already, and the way to take them
 * out. `say` is the toast for both; `undo` alone is for a page with its own.
 *
 * Undo looks at the draft again first (XA-2): one closed by now was added on
 * purpose somewhere else, and its bottles stay.
 */
export function useAlreadyAdded() {
  const takeBack = useTakeBack();
  const undoAdd = useUndoAdd();
  const client = useClient();
  const undo = async (error: AlreadyAddedError): Promise<void> => {
    const { draftId, item, cellars, batchId } = error.added;
    const again = (words: string) =>
      notify(words, {
        tone: "error",
        actionLabel: "Try again",
        undo: () => void undo(error),
      });
    let closed: ReturnType<typeof closedDraft>;
    try {
      closed = closedDraft(
        draftId,
        await readDraftNow(readsSoon(client), draftId),
      );
    } catch {
      again(UNREACHED);
      return;
    }
    if (closed !== undefined) {
      notify(
        `${item.name} was added somewhere else, so nothing was taken back.`,
      );
      return;
    }
    if (batchId !== undefined) {
      try {
        const back = await undoAdd(batchId);
        if (back === null) again(`Not sure ${item.name} came back out.`);
        else notify(undoneWords(back));
      } catch (cause) {
        notify(cause instanceof Error ? cause.message : UNREACHED, {
          tone: "error",
        });
      }
      return;
    }
    const total = { removed: 0, kept: 0, missing: 0 };
    for (const [cellarId, ids] of cellars) {
      const back = await takeBack(cellarId, ids);
      if (back === null) {
        again(`Not sure ${item.name} came back out.`);
        return;
      }
      total.removed += back.removed;
      total.kept += back.kept;
      total.missing += back.missing;
    }
    notify(takenBackWords(total));
  };
  const say = (error: AlreadyAddedError) =>
    notify(error.message, {
      undo: () => void undo(error),
      // There is more to read here than "Added".
      durationMs: 2 * UNDO_TOAST_MS,
    });
  return { undo, say };
}
