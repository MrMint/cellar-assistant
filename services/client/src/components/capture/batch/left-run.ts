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
import type { CaptureQueue } from "./captures";
import { landing } from "./landing";
import { currentCaptures, isGoing } from "./registry";
import { takeOut } from "./take-out";

/**
 * R-512 (LB36): Add was left while its run still had photos to send or read.
 * They go on without it, and one toast says how far they are, as it does on a
 * phone: kept only once they are. Returns the end of it, for when the run is
 * shown again.
 */
export const watchLeftRun = (
  queue: CaptureQueue,
  { openToFinish, refresh }: { openToFinish: () => void; refresh: () => void },
): (() => void) => {
  const id = `left-run-${queue.cellarId}`;
  const left = new Set(
    queue
      .snapshot()
      .rows.filter(isGoing)
      .map((row) => row.id),
  );
  if (left.size === 0) return () => {};
  const many = left.size > 1;
  let said = "";
  const say = (words: string, options: NotifyOptions) => {
    if (words === said) return;
    said = words;
    void notify(words, { ...options, id });
  };
  let unsubscribe = () => {};
  const look = () => {
    const { rows: all, stopped } = queue.snapshot();
    const rows = all.filter((row) => left.has(row.id));
    const isReading = rows.some((row) => row.status === "reading");
    const isSending = rows.some(
      (row) => isGoing(row) && row.sent !== true && row.kept !== true,
    );
    if (stopped === null || isReading ? rows.some(isGoing) : false) {
      say(
        isSending
          ? `Saving the photo${many ? "s" : ""}`
          : `Reading the label${many ? "s" : ""}`,
        { tone: "loading" },
      );
      return;
    }
    const { toast } = landing(queue.cellarId, rows, {
      stopped: stopped !== null,
    });
    const waits = rows.some((row) => row.status === "waiting");
    if (waits && stopped !== null) {
      // Still here, and sent again from the toast, or once back online.
      say(toast?.message ?? stopped.title, {
        tone: "error",
        description: stopped.detail,
        actionLabel: "Try again",
        undo: queue.resume,
        durationMs: 60_000,
      });
      return;
    }
    unsubscribe();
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
      say(many ? toast.message : message, { actionLabel, undo: openToFinish });
    }
  };
  unsubscribe = queue.subscribe(look);
  look();
  return () => {
    unsubscribe();
    // One that ended has its say.
    const going = queue
      .snapshot()
      .rows.some((row) => left.has(row.id) && isGoing(row));
    if (going) dismissNotification(id);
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
      durationMs: 60_000,
    });
  }
  return () => dismissNotification(HELD_ID);
};

/** {@link watchLeftRun} from the dialog's close, X or not, to its next open. */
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
    // Done ended its run, and said what became of it.
    const queue = currentCaptures();
    if (queue === null) return;
    return watchLeftRun(queue, {
      openToFinish: () => deps.current.openToFinish(),
      refresh: () => deps.current.refresh(),
    });
  }, [open, count, problem]);
}
