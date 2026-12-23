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
import { holdPage } from "@/components/common/OnboardingWizard/left-photo";
import { useBackgroundRefresh } from "@/hooks/useBackgroundRefresh";
import type { CaptureQueue, CaptureRow } from "./captures";
import { landing } from "./landing";
import { currentCaptures } from "./registry";
import { takeOut } from "./take-out";

const isGoing = ({ status }: CaptureRow): boolean =>
  status === "waiting" || status === "reading";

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
  let release: (() => void) | undefined;
  const hold = (sending: boolean) => {
    if (sending) release ??= holdPage();
    else {
      release?.();
      release = undefined;
    }
  };
  let unsubscribe = () => {};
  const look = () => {
    const { rows: all, stopped } = queue.snapshot();
    const rows = all.filter((row) => left.has(row.id));
    const isReading = rows.some((row) => row.status === "reading");
    const isSending = rows.some(
      (row) => isGoing(row) && row.sent !== true && row.kept !== true,
    );
    hold(isSending);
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
    hold(false);
    // One that ended has its say.
    const going = queue
      .snapshot()
      .rows.some((row) => left.has(row.id) && isGoing(row));
    if (going) dismissNotification(id);
  };
};

/** {@link watchLeftRun} from the dialog's close, X or not, to its next open. */
export function useLeftRun(open: boolean): void {
  const navigate = useNavigate();
  const refresh = useBackgroundRefresh();
  const deps = useRef({ openToFinish: () => {}, refresh });
  deps.current = { openToFinish: () => navigate.push(TO_FINISH_HREF), refresh };
  useEffect(() => {
    // Done ended its run, and said what became of it.
    const queue = open ? null : currentCaptures();
    if (queue === null) return;
    return watchLeftRun(queue, {
      openToFinish: () => deps.current.openToFinish(),
      refresh: () => deps.current.refresh(),
    });
  }, [open]);
}
