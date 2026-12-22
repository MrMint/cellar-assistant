"use client";

import {
  createContext,
  type ReactNode,
  useCallback,
  useContext,
  useMemo,
  useRef,
  useState,
} from "react";
import type { CameraFailure } from "@/lib/camera/camera-status";

type NoCameraReason = Extract<CameraFailure, "missing" | "unsupported">;

/** Whether a camera failure means this device has none to try again. */
export const isNoCamera = (
  reason: CameraFailure | undefined,
): reason is NoCameraReason => reason === "missing" || reason === "unsupported";

type NoCamera = {
  /** Set once a camera on this screen found there is none; null until then. */
  readonly reason: NoCameraReason | null;
  readonly report: (reason: NoCameraReason | null) => void;
  /** The camera's photo picker, for a button outside it. */
  readonly choosePhoto: () => void;
  readonly setPicker: (open: (() => void) | null) => void;
};

const NoCameraContext = createContext<NoCamera>({
  reason: null,
  report: () => {},
  choosePhoto: () => {},
  setPicker: () => {},
});

/**
 * VF-10: each photo and each mode mounts a camera of its own. One that found
 * no camera on this device says so here, so the next one does not ask to
 * turn it on, and no words offer to shoot.
 */
export const useNoCamera = (): NoCamera => useContext(NoCameraContext);

export function NoCameraProvider({ children }: { children: ReactNode }) {
  const [reason, report] = useState<NoCameraReason | null>(null);
  const picker = useRef<(() => void) | null>(null);
  const choosePhoto = useCallback(() => picker.current?.(), []);
  const setPicker = useCallback((open: (() => void) | null) => {
    picker.current = open;
  }, []);
  const value = useMemo(
    () => ({ reason, report, choosePhoto, setPicker }),
    [reason, choosePhoto, setPicker],
  );
  return (
    <NoCameraContext.Provider value={value}>
      {children}
    </NoCameraContext.Provider>
  );
}
