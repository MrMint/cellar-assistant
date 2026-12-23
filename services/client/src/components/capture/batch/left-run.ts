"use client";

import { useEffect, useRef } from "react";
import {
  dismissNotification,
  type NotifyOptions,
  notify,
} from "@/components/app/notify";
import { useNavigate } from "@/components/app/useNavigate";
import {
  finishLaterToast,
  TO_FINISH_HREF,
} from "@/components/common/OnboardingWizard/draft-save";
import { useBackgroundRefresh } from "@/hooks/useBackgroundRefresh";
import { type CaptureQueue, RUN_INSTEAD } from "./captures";
import { landing } from "./landing";
import {
  beginSitting,
  hasStopped,
  isGoing,
  isUnsent,
  sittingRows,
  subscribeCaptures,
  unendedCaptures,
} from "./registry";
import { takeOut } from "./take-out";

/**
 * R-512 (LB36): Add was left while its run still had photos to send or read.
 * They go on without it, and one toast says how far they are, as it does on a
 * phone: kept only once they are. It counts every photo sent or going since Add
 * was opened, so its numbers add up to what was chosen (R-600), and none from
 * before (R-619). Returns the end of it, for when the run is shown again.
 */
export const watchLeftRun = (
  queue: CaptureQueue,
  { openToFinish, refresh }: { openToFinish: () => void; refresh: () => void },
): (() => void) => {
  const id = `left-run-${queue.id}`;
  const left = queue.snapshot().rows.filter(isGoing).length;
  if (left === 0) return () => {};
  const many = left > 1;
  let said = "";
  const say = (words: string, options: NotifyOptions) => {
    if (words === said) return;
    said = words;
    void notify(words, { ...options, id });
  };
  let unsubscribe = () => {};
  const look = () => {
    const { stopped, over } = queue.snapshot();
    const rows = sittingRows(queue);
    if (over === true) {
      unsubscribe();
      dismissNotification(id);
      return;
    }
    const isReading = rows.some((row) => row.status === "reading");
    const isSending = rows.some(isUnsent);
    if (stopped === null || isReading ? rows.some(isGoing) : false) {
      say(
        isSending
          ? `Saving the photo${many ? "s" : ""}`
          : `Reading the label${many ? "s" : ""}`,
        { tone: "loading" },
      );
      return;
    }
    if (stopped !== null && rows.some((row) => row.status === "waiting")) {
      // Still here, and sent again from the toast, or once back online.
      const unread = rows.filter(isUnsent).length;
      const { toast: rest } = landing(
        queue.cellarId,
        rows.filter((row) => !isUnsent(row)),
        { stopped: true, late: true },
      );
      const words = [
        unread > 0
          ? `${unread} ${unread === 1 ? "photo wasn’t" : "photos weren’t"} read`
          : null,
        rest?.message ?? null,
      ].filter((part) => part !== null);
      say(words.join(" · "), {
        tone: "error",
        // Why, as Add says it. Neither way on is in reach of a toast.
        description: `${stopped.title}. ${stopped.detail.replace(
          RUN_INSTEAD,
          "open Add and press Done to keep the photos in To finish",
        )}`,
        actionLabel: "Try again",
        undo: queue.resume,
        // Its next words come under this id (R-590).
        keepOnAction: true,
        durationMs: 60_000,
      });
      return;
    }
    unsubscribe();
    const { toast } = landing(queue.cellarId, rows, { late: true });
    if (toast === null) dismissNotification(id);
    else if (toast.kind === "added") {
      say(toast.message, {
        actionAriaLabel: toast.undoLabel,
        undo: () => takeOut(queue, toast.rowIds, { refresh }),
      });
    } else if (toast.kind === "unsent") {
      say(toast.message, { tone: "error" });
    } else {
      const { message, actionLabel } = finishLaterToast({});
      say(rows.length > 1 ? toast.message : message, {
        actionLabel,
        undo: openToFinish,
      });
    }
  };
  unsubscribe = queue.subscribe(look);
  look();
  return () => {
    unsubscribe();
    // One that ended has its say.
    if (queue.snapshot().rows.some(isGoing)) dismissNotification(id);
  };
};

/** Photos the dialog holds until the cellar list answers (R-565). */
export type HeldPhotos = {
  readonly count: number;
  /** Why they can't go: the list failed, or has no cellar. Null: not yet known. */
  readonly problem: "failed" | "no-cellar" | null;
  readonly retry: () => void;
  readonly reopen: () => void;
};

const HELD_ID = "left-held";

const sayHeld = (
  { count, problem }: Pick<HeldPhotos, "count" | "problem">,
  act: { retry: () => void; reopen: () => void },
): (() => void) => {
  const photos = count > 1 ? "photos" : "photo";
  if (problem === null) {
    void notify(`Saving the ${photos}`, { tone: "loading", id: HELD_ID });
  } else {
    const isFailed = problem === "failed";
    void notify(`The ${photos} ${count > 1 ? "aren’t" : "isn’t"} saved yet`, {
      tone: "error",
      id: HELD_ID,
      description: isFailed
        ? "Couldn’t load your cellars."
        : "You have no cellar to add to.",
      actionLabel: isFailed ? "Try again" : "Open Add",
      undo: isFailed ? act.retry : act.reopen,
      // A read that fails again at once says so here (R-590).
      keepOnAction: isFailed,
      durationMs: 60_000,
    });
  }
  return () => dismissNotification(HELD_ID);
};

/**
 * {@link watchLeftRun}, for each run, from the dialog's close, X or not, to
 * its next open. Done ended its run and said what became of it; one that
 * comes back since, stopped, is said here.
 */
export function useLeftRun(open: boolean, held: HeldPhotos): void {
  const navigate = useNavigate();
  const refresh = useBackgroundRefresh();
  const deps = useRef({ openToFinish: () => {}, refresh, held });
  deps.current = {
    openToFinish: () => navigate.push(TO_FINISH_HREF),
    refresh,
    held,
  };
  const { count } = held;
  // Heard only while photos are held.
  const problem = count > 0 ? held.problem : null;
  useEffect(() => {
    if (open) beginSitting();
  }, [open]);
  useEffect(() => {
    if (open) return;
    if (count > 0) {
      return sayHeld(
        { count, problem },
        {
          retry: () => deps.current.held.retry(),
          reopen: () => deps.current.held.reopen(),
        },
      );
    }
    const watched = new Map<CaptureQueue, () => void>();
    const watch = (queue: CaptureQueue) => {
      if (watched.has(queue)) return;
      const stop = watchLeftRun(queue, {
        openToFinish: () => deps.current.openToFinish(),
        refresh: () => deps.current.refresh(),
      });
      watched.set(queue, stop);
    };
    unendedCaptures().forEach(watch);
    const unsubscribe = subscribeCaptures(() => {
      for (const queue of unendedCaptures()) {
        // One that starts is shown where it was started.
        if (hasStopped(queue.snapshot())) watch(queue);
      }
    });
    return () => {
      unsubscribe();
      for (const stop of watched.values()) stop();
    };
  }, [open, count, problem]);
}
