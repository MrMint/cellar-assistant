import { useEffect, useRef, useState } from "react";
import {
  type FramePixels,
  LIGHT_SAMPLE_SIDE,
  type LightState,
  meanLuma,
  nextLight,
} from "@/lib/camera/frame-quality";

/** How often the live picture's light is sampled (ms). */
export const LIGHT_METER_INTERVAL_MS = 1000;

/**
 * Whether the live picture is too dark to read, for the torch hint. A 48 px
 * sample once a second — its own slow timer rather than the barcode loop,
 * which stops after a read and never runs in Menu or Recipe, where a dark
 * page needs the light just as much. Off while `active` is false (no torch,
 * the torch already on, the camera not live), and starts again from light.
 */
export function useLightMeter({
  sampleFrame,
  active,
  intervalMs = LIGHT_METER_INTERVAL_MS,
}: {
  sampleFrame: (maxSide: number) => FramePixels | null;
  active: boolean;
  intervalMs?: number;
}): boolean {
  const [dark, setDark] = useState(false);
  const stateRef = useRef<LightState>({ dark: false, run: 0 });
  const sampleRef = useRef(sampleFrame);
  sampleRef.current = sampleFrame;

  useEffect(() => {
    stateRef.current = { dark: false, run: 0 };
    setDark(false);
    if (!active) return;
    const timer = setInterval(() => {
      const pixels = sampleRef.current(LIGHT_SAMPLE_SIDE);
      if (pixels === null) return;
      const next = nextLight(stateRef.current, meanLuma(pixels));
      stateRef.current = next;
      setDark(next.dark);
    }, intervalMs);
    return () => clearInterval(timer);
  }, [active, intervalMs]);

  return dark;
}
