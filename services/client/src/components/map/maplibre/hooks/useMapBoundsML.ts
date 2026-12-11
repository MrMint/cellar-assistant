"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { MapBounds } from "../../types";

/**
 * How long the map rests after a `moveend` before its box counts as settled.
 * F-22 (W-P11): it was 1,000 ms on a phone and 500 on desktop, and the town
 * and edge chips, which read the settled box, lagged the map by 0.7–2 s.
 * `moveend` already fires once per gesture, after its inertia, so this only
 * merges gestures that follow each other at once (a flick, then a catch).
 * One In view chain still runs per settled box (FR-3): a box that settles
 * after another aborts the old chain.
 */
export const BOUNDS_SETTLE_MS = 250;

type Scheduler = {
  set: (run: () => void, ms: number) => unknown;
  clear: (handle: unknown) => void;
};

const TIMERS: Scheduler = {
  set: (run, ms) => setTimeout(run, ms),
  clear: (handle) => clearTimeout(handle as ReturnType<typeof setTimeout>),
};

/**
 * The settle rule alone: each `push` restarts the wait, and only the last
 * box of a run reaches `onSettle`, `BOUNDS_SETTLE_MS` after it.
 */
export function boundsSettler(
  onSettle: (bounds: MapBounds) => void,
  timers: Scheduler = TIMERS,
) {
  let handle: unknown = null;
  return {
    push(bounds: MapBounds) {
      if (handle !== null) timers.clear(handle);
      handle = timers.set(() => {
        handle = null;
        onSettle(bounds);
      }, BOUNDS_SETTLE_MS);
    },
    cancel() {
      if (handle !== null) timers.clear(handle);
      handle = null;
    },
  };
}

export function useMapBoundsML() {
  const [bounds, setBounds] = useState<MapBounds | undefined>();
  const settlerRef = useRef<ReturnType<typeof boundsSettler> | null>(null);
  settlerRef.current ??= boundsSettler(setBounds);
  useEffect(() => () => settlerRef.current?.cancel(), []);

  const handleBoundsChange = useCallback((newBounds: MapBounds) => {
    settlerRef.current?.push(newBounds);
  }, []);

  return { bounds, handleBoundsChange };
}
