"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { feedback } from "@/lib/feedback";
import type { MakeStep } from "./steps";
import {
  idleTimer,
  remainingMs,
  resetTimer,
  type TimerState,
  tickTimer,
  toggleTimer,
} from "./timer";

export type StepTimerView = {
  readonly stepIndex: number;
  readonly status: TimerState["status"];
  readonly remainingMs: number;
  readonly durationMs: number;
};

/**
 * Every timed step's countdown, held by Make mode rather than by the step on
 * screen, so a timer keeps running when you move to another step (lead's
 * ruling 4 on the Recipes-Make board) and the segment bar can show it.
 * One shared tick, four times a second, while any of them runs; a timer
 * that reaches zero plays the success cue once.
 *
 * `current` is the step on screen: a timer that ended while another step was
 * showing stays in the segment bar until its own step is looked at.
 */
export const useStepTimers = (steps: readonly MakeStep[], current: number) => {
  const idle = (): ReadonlyMap<number, TimerState> =>
    new Map(
      steps.flatMap((step, index) =>
        step.timerSeconds === null
          ? []
          : [[index, idleTimer(step.timerSeconds * 1000)] as const],
      ),
    );
  const [timers, setTimers] = useState(idle);
  const [seen, setSeen] = useState<ReadonlySet<number>>(new Set());
  const [now, setNow] = useState(() => Date.now());
  const anyRunning = Array.from(timers.values()).some(
    (t) => t.status === "running",
  );
  const done = useRef(new Set<number>());

  useEffect(() => {
    if (!anyRunning) return;
    const id = setInterval(() => {
      const at = Date.now();
      setNow(at);
      setTimers((current) => {
        const next = new Map(current);
        for (const [index, timer] of Array.from(current.entries())) {
          next.set(index, tickTimer(timer, at));
        }
        return next;
      });
    }, 250);
    return () => clearInterval(id);
  }, [anyRunning]);

  // A timer that reached zero is heard once (outside the state updater, which
  // React may run twice).
  useEffect(() => {
    timers.forEach((timer, index) => {
      if (timer.status === "done" && !done.current.has(index)) {
        done.current.add(index);
        feedback("success");
      }
    });
  }, [timers]);

  const toggle = useCallback((index: number) => {
    const at = Date.now();
    setNow(at);
    setTimers((current) => {
      const timer = current.get(index);
      if (timer === undefined) return current;
      const next = new Map(current);
      const base = timer.status === "done" ? resetTimer(timer) : timer;
      next.set(index, toggleTimer(base, at));
      return next;
    });
  }, []);

  useEffect(() => {
    timers.forEach((timer, index) => {
      if (timer.status !== "done") done.current.delete(index);
    });
  }, [timers]);

  // Looking at a finished step is seeing it; starting it again un-sees it.
  const currentStatus = timers.get(current)?.status;
  useEffect(() => {
    if (currentStatus === undefined) return;
    setSeen((before) => {
      const next = new Set(before);
      if (currentStatus === "done") next.add(current);
      else next.delete(current);
      return next;
    });
  }, [current, currentStatus]);

  /** Every timer back to its start, for making the recipe again. */
  const reset = () => {
    setTimers(idle());
    setSeen(new Set());
  };

  const view = (index: number): StepTimerView | null => {
    const timer = timers.get(index);
    if (timer === undefined) return null;
    return {
      stepIndex: index,
      status: timer.status,
      remainingMs: remainingMs(timer, now),
      durationMs: timer.durationMs,
    };
  };

  // The one timer of another step the segment bar shows: a finished one
  // nobody has looked at yet, else a running one.
  const others = Array.from(timers.entries()).filter(([i]) => i !== current);
  const other =
    others.find(([i, timer]) => timer.status === "done" && !seen.has(i)) ??
    others.find(([, timer]) => timer.status === "running");
  const elsewhere = other === undefined ? null : view(other[0]);

  return { view, toggle, reset, elsewhere };
};
