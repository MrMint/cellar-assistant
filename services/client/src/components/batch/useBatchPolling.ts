"use client";

import { useEffect, useRef } from "react";
import { type BatchStatus, isBatchMoving } from "./batch-words";

/** LB17: how often a running batch is asked for. */
export const BATCH_POLL_MS = 2_000;

/**
 * LB17: asks again every 2 s while the batch runs or is being undone, never
 * while the tab is hidden, and once on return. `onSettled` runs when it stops
 * changing, for the lists it touched: their pages can't be patched.
 */
export function useBatchPolling(
  status: BatchStatus | undefined,
  { ask, onSettled }: { ask: () => void; onSettled: () => void },
): void {
  const act = useRef({ ask, onSettled });
  useEffect(() => {
    act.current = { ask, onSettled };
  });
  const moving = status !== undefined && isBatchMoving(status);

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
    if (status === undefined) return;
    if (wasMoving.current && !moving) {
      act.current.onSettled();
    }
    wasMoving.current = moving;
  }, [moving, status]);
}
