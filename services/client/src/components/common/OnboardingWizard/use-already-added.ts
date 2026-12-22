import { notify, UNDO_TOAST_MS } from "@/components/app/notify";
import {
  takenBackWords,
  useTakeBack,
} from "@/components/capture/import/take-back";
import type { AlreadyAddedError } from "./draft-bottles";

/**
 * WM-1: which bottles of a draft are in already, and the way to take them
 * out. `say` is the toast for both; `undo` alone is for a page with its own.
 */
export function useAlreadyAdded() {
  const takeBack = useTakeBack();
  const undo = async ({ added }: AlreadyAddedError): Promise<void> => {
    const total = { removed: 0, kept: 0, missing: 0 };
    for (const [cellarId, ids] of added.cellars) {
      const back = await takeBack(cellarId, ids);
      if (back === null) {
        notify(
          `Couldn’t take back ${added.item.name}. Try it from the cellar.`,
          {
            tone: "error",
          },
        );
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
