import { useEffect, useRef } from "react";
import {
  type FramePixels,
  QUALITY_SAMPLE_SIDE,
} from "@/lib/camera/frame-quality";
import {
  initialSteady,
  nextSteady,
  STEADY_SHOT,
  type SteadyState,
} from "@/lib/camera/steady-shot";

/**
 * While `active`, sample the picture every {@link STEADY_SHOT.intervalMs}
 * and call `onFire` once it has been steady and fine for a moment
 * (`lib/camera/steady-shot.ts`). Fires at most once per activation.
 */
export function useAutoShutter({
  active,
  sampleFrame,
  onFire,
  intervalMs = STEADY_SHOT.intervalMs,
}: {
  active: boolean;
  sampleFrame: (maxSide: number) => FramePixels | null;
  onFire: () => void;
  intervalMs?: number;
}): void {
  const sampleRef = useRef(sampleFrame);
  sampleRef.current = sampleFrame;
  const fireRef = useRef(onFire);
  fireRef.current = onFire;

  useEffect(() => {
    if (!active) return;
    let state: SteadyState = initialSteady;
    const timer = setInterval(() => {
      const sample = sampleRef.current(QUALITY_SAMPLE_SIDE);
      if (sample === null) return;
      const next = nextSteady(state, sample);
      state = next.state;
      if (!next.fire) return;
      clearInterval(timer);
      fireRef.current();
    }, intervalMs);
    return () => clearInterval(timer);
  }, [active, intervalMs]);
}
