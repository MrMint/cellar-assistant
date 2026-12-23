"use client";

import { useEffect, useRef } from "react";
import { type BatchStatus, isBatchMoving } from "./batch-words";

/** LB17: how often a running batch is asked for. */
export const BATCH_POLL_MS = 2_000;

export type BatchPollingOptions = {
  ask: () => void;
  onSettled: () => void;
  /** Its end isn't known, whatever `status` says: it is asked for. */
  open?: boolean;
  /** A read failed: once `status` is known it may have ended meanwhile. */
  missed?: boolean;
};

/**
 * LB17: asks again every 2 s while the batch runs or is being undone, never
 * while the tab is hidden, and once on return. `onSettled` runs when it stops
 * changing, for the lists it touched: their pages can't be patched.
 */
export function useBatchPolling(
  status: BatchStatus | undefined,
  { ask, onSettled, open = false, missed = false }: BatchPollingOptions,
): void {
  const act = useRef({ ask, onSettled });
  useEffect(() => {
    act.current = { ask, onSettled };
  });
  const moving = open || (status !== undefined && isBatchMoving(status));

  useEffect(() => {
    if (!moving) return;
    let timer: ReturnType<typeof setInterval> | undefined;
    const stop = () => {
      clearInterval(timer);
      timer = undefined;
    };
    const start = () => {
      timer ??= setInterval(() => act.current.ask(), BATCH_POLL_MS);
    };
    const onVisibility = () => {
      if (document.hidden) {
        stop();
        return;
      }
      act.current.ask();
      start();
    };
    if (!document.hidden) start();
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      stop();
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, [moving]);

  const wasMoving = useRef(false);
  useEffect(() => {
    // Not read just now is not settled.
    if (status === undefined) {
      if (missed) wasMoving.current = true;
      return;
    }
    if (wasMoving.current && !moving) {
      act.current.onSettled();
    }
    wasMoving.current = moving;
  }, [moving, status, missed]);
}
