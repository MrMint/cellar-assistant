"use client";

import { useCallback, useSyncExternalStore } from "react";
import { useClient } from "urql";
import { notify } from "@/components/app/notify";
import { useNavigate } from "@/components/app/useNavigate";
import { useTakeBack } from "@/components/capture/import/take-back";
import { UndoUnfinished } from "@/components/common/OnboardingWizard/undo-file";
import { useDraftWrite } from "@/components/common/OnboardingWizard/useDraftWrite";
import { DiscardNeedsDetailsDraftMutation } from "@/components/drafts/queries";
import { useBackgroundRefresh } from "@/hooks/useBackgroundRefresh";
import { defaultItemType, readCapturePrefs } from "@/lib/capture/capture-prefs";
import { feedback } from "@/lib/feedback";
import { captureDepsFor } from "./capture-deps";
import type { CaptureQueue, CaptureSnapshot } from "./captures";
import { landing } from "./landing";
import {
  currentCaptures,
  endCaptures,
  startCaptures,
  subscribeCaptures,
} from "./registry";

const NO_SNAPSHOT = () => null;
const noop = () => () => {};

/** A run's rows, live. */
export function useCaptureSnapshot(
  queue: CaptureQueue | null,
): CaptureSnapshot | null {
  return useSyncExternalStore(
    queue?.subscribe ?? noop,
    queue?.snapshot ?? NO_SNAPSHOT,
    queue?.snapshot ?? NO_SNAPSHOT,
  );
}

/** The run going now (`startCaptures`), and its rows. */
export function useCaptures(): {
  queue: CaptureQueue | null;
  snapshot: CaptureSnapshot | null;
} {
  const queue = useSyncExternalStore(
    subscribeCaptures,
    currentCaptures,
    NO_SNAPSHOT,
  );
  return { queue, snapshot: useCaptureSnapshot(queue) };
}

/**
 * MC-captures for a component: `(files, cellarId) => CaptureQueue`, with this
 * page's API client and the last-used kind as each photo's first guess.
 */
export function useStartCaptures(): (
  files: readonly File[],
  cellarId: string,
) => CaptureQueue {
  const client = useClient();
  // F-178: a session a resend or Replace photo replaces is thrown out.
  const discardDraft = useDraftWrite(DiscardNeedsDetailsDraftMutation);
  const takeBack = useTakeBack();
  const refresh = useBackgroundRefresh();
  return useCallback(
    (files, cellarId) => {
      const queue = startCaptures(
        files,
        cellarId,
        captureDepsFor(
          client,
          defaultItemType(null, readCapturePrefs()),
          takeBack,
          (onboardingId) => {
            void discardDraft({ onboardingId });
          },
        ),
      );
      // V1-10: once the photos are read, "N to finish" is read again.
      void queue.idle().then(refresh);
      return queue;
    },
    [client, discardDraft, takeBack, refresh],
  );
}

/**
 * Done (Add-desktop `landed` / `kept`): end the run, go to its shelf with
 * `?landed=`, and say what happened in the 460 toast.
 */
export function useFinishRun(): (queue: CaptureQueue) => void {
  const navigate = useNavigate();
  const refresh = useBackgroundRefresh();
  return useCallback(
    (queue) => {
      // V1-10: photos added since the first, too.
      void queue.idle().then(refresh);
      const { rows, stopped } = queue.snapshot();
      const { href, toast } = landing(queue.cellarId, rows, {
        stopped: stopped !== null,
      });
      if (stopped !== null) queue.drop();
      endCaptures(queue);
      navigate.push(href);
      if (toast?.kind === "kept") {
        const to = toast.href;
        notify(toast.message, {
          actionLabel: "View",
          undo: () => navigate.push(to),
        });
      } else if (toast?.kind === "unsent") {
        notify(toast.message);
      } else if (toast?.kind === "added") {
        const takeOut = () => {
          void Promise.allSettled(toast.rowIds.map((id) => queue.undo(id)))
            .then((all) => {
              const stuck = all.find((one) => one.status === "rejected");
              if (stuck !== undefined) throw stuck.reason;
              refresh();
              feedback("success");
              notify("Taken back out");
              navigate.replace(landing(queue.cellarId, []).href);
            })
            .catch((error: unknown) => {
              feedback("refuse");
              notify(
                error instanceof Error
                  ? error.message
                  : "That bottle stayed in.",
                {
                  tone: "error",
                  // The ones already out are left alone.
                  ...(error instanceof UndoUnfinished
                    ? { actionLabel: "Try again", undo: takeOut }
                    : {}),
                },
              );
            });
        };
        notify(toast.message, {
          actionAriaLabel: toast.undoLabel,
          undo: takeOut,
        });
      }
    },
    [navigate, refresh],
  );
}
