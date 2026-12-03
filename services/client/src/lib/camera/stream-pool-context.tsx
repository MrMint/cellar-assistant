"use client";

import {
  createContext,
  type ReactNode,
  useContext,
  useEffect,
  useState,
} from "react";
import { createStreamPool, type StreamPool } from "./stream-pool";

const CameraStreamPoolContext = createContext<StreamPool<MediaStream> | null>(
  null,
);

/** The pool a camera inside {@link CameraStreamPool} parks its stream in. */
export const useCameraStreamPool = (): StreamPool<MediaStream> | null =>
  useContext(CameraStreamPoolContext);

/**
 * Cameras mounted inside share one stream across remounts (`stream-pool.ts`):
 * Add's mode switch, search's Scan · Photo. Unmounting this stops it.
 */
export function CameraStreamPool({ children }: { children: ReactNode }) {
  const [pool] = useState(() => createStreamPool<MediaStream>());
  useEffect(() => {
    pool.open();
    return () => pool.close();
  }, [pool]);
  return (
    <CameraStreamPoolContext.Provider value={pool}>
      {children}
    </CameraStreamPoolContext.Provider>
  );
}
