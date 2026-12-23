import { notify } from "@/components/app/notify";
import { UndoUnfinished } from "@/components/common/OnboardingWizard/undo-file";
import { feedback } from "@/lib/feedback";
import type { CaptureQueue } from "./captures";

/** Undo of the bottles a run filed: `rowIds`' come back out, and it says so. */
export const takeOut = (
  queue: CaptureQueue,
  rowIds: readonly string[],
  { refresh, after }: { refresh: () => void; after?: () => void },
): void => {
  void Promise.allSettled(rowIds.map((id) => queue.undo(id)))
    .then((all) => {
      const stuck = all.find((one) => one.status === "rejected");
      if (stuck !== undefined) throw stuck.reason;
      refresh();
      feedback("success");
      notify("Taken back out");
      after?.();
    })
    .catch((error: unknown) => {
      feedback("refuse");
      notify(
        error instanceof Error ? error.message : "That bottle stayed in.",
        {
          tone: "error",
          // The ones already out are left alone.
          ...(error instanceof UndoUnfinished
            ? {
                actionLabel: "Try again",
                undo: () =>
                  takeOut(queue, rowIds, {
                    refresh,
                    ...(after === undefined ? {} : { after }),
                  }),
              }
            : {}),
        },
      );
    });
};
