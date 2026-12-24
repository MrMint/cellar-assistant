"use client";

import { useCallback, useSyncExternalStore } from "react";
import { useClient } from "urql";
import { dismissNotification, notify } from "@/components/app/notify";
import { afterHistorySettles } from "@/components/app/overlays/layers";
import { useNavigate } from "@/components/app/useNavigate";
import { useTakeBack } from "@/components/capture/import/take-back";
import { landOn } from "@/components/common/OnboardingWizard/land-on";
import { useLeftReads } from "@/components/common/OnboardingWizard/useLeftReads";
import { useBackgroundRefresh } from "@/hooks/useBackgroundRefresh";
import { defaultItemType, readCapturePrefs } from "@/lib/capture/capture-prefs";
import { captureDepsFor } from "./capture-deps";
import type { CaptureQueue, CaptureSnapshot } from "./captures";
import { type Landing, landing } from "./landing";
import {
  currentCaptures,
  endCaptures,
  hasStopped,
  isGoing,
  isUnsent,
  sittingRows,
  startCaptures,
  subscribeCaptures,
} from "./registry";
import { takeOut } from "./take-out";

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
  const leftReads = useLeftReads();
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
          leftReads,
        ),
      );
      // V1-10: once the photos are read, "N to finish" is read again.
      void queue.idle().then(refresh);
      return queue;
    },
    [client, leftReads, takeBack, refresh],
  );
}

/**
 * Calls `say` once every photo of an ended run has settled, under the toast's
 * id; until then, that they are being saved, then read. A run that stops with
 * photos held only here comes back, and `useLeftRun` says it (LB53).
 */
const onceSettled = (queue: CaptureQueue, say: (id: string) => void): void => {
  const id = `done-run-${queue.id}`;
  const many = queue.snapshot().rows.filter(isGoing).length > 1 ? "s" : "";
  const wait = (words: string) => notify(words, { tone: "loading", id });
  let isSending = queue.snapshot().rows.some(isUnsent);
  wait(isSending ? `Saving the photo${many}` : `Reading the label${many}`);
  const unsubscribe = queue.subscribe(() => {
    const snapshot = queue.snapshot();
    const { rows, over } = snapshot;
    const isUnsaid = rows.some(isUnsent);
    if (rows.some(isGoing) && !hasStopped(snapshot) && over !== true) {
      if (isSending && !isUnsaid) {
        isSending = false;
        wait(`Reading the label${many}`);
      }
      return;
    }
    unsubscribe();
    if (isUnsaid || over === true) dismissNotification(id);
    else say(id);
  });
};

/**
 * Done (Add-desktop `landed` / `kept`): end the run, go to its shelf with
 * `?landed=`, and say what happened in the 460 toast. From the run's own page
 * (`isOwnPage`) the shelf takes that page's place: Back never opens it empty
 * (R-621). It never steps back to a shelf already behind, which would lose
 * the marks, unless there are none.
 */
export function useFinishRun(): (
  queue: CaptureQueue,
  isOwnPage?: boolean,
) => void {
  const navigate = useNavigate();
  const refresh = useBackgroundRefresh();
  return useCallback(
    (queue, isOwnPage = false) => {
      const { rows, stopped } = queue.snapshot();
      const isOver = stopped !== null || !rows.some(isGoing);
      // Before the replace below: Next pushes one a Server Action follows.
      if (isOwnPage) refresh();
      // V1-10: photos added since the first, too.
      if (!isOwnPage || !isOver) void queue.idle().then(refresh);
      const { href } = landing(queue.cellarId, rows);
      // R-619: the shelf marks the whole run; the toast, and its Undo, are
      // only of the photos since Add was opened.
      const { toast } = landing(queue.cellarId, sittingRows(queue), {
        stopped: stopped !== null,
      });
      const say = (said: Landing["toast"], id?: string) => {
        const under = id === undefined ? {} : { id };
        if (said === null) {
          if (id !== undefined) dismissNotification(id);
        } else if (said.kind === "kept") {
          notify(said.message, {
            ...under,
            actionLabel: "View",
            undo: () => navigate.push(said.href),
          });
        } else if (said.kind === "unsent") {
          notify(said.message, under);
        } else {
          notify(said.message, {
            ...under,
            actionAriaLabel: said.undoLabel,
            undo: () =>
              takeOut(queue, said.rowIds, {
                refresh,
                // Said late, the person may be on another page by now.
                ...(id === undefined
                  ? {
                      after: () =>
                        navigate.replace(landing(queue.cellarId, []).href),
                    }
                  : {}),
              }),
          });
        }
      };
      if (stopped !== null) queue.drop();
      endCaptures(queue);
      if (!isOwnPage) navigate.push(href);
      else if (href.includes("?"))
        afterHistorySettles(() => navigate.replace(href));
      else landOn(navigate, href);
      if (!isOver) {
        onceSettled(queue, (id) =>
          say(landing(queue.cellarId, sittingRows(queue)).toast, id),
        );
      } else say(toast);
    },
    [navigate, refresh],
  );
}
