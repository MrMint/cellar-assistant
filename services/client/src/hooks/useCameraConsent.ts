"use client";

import { useCallback, useEffect, useState } from "react";
import {
  type FlagStorage,
  type PermissionsLike,
  queryCameraPermission,
  rememberCameraSeen,
  shouldExplainCamera,
} from "@/lib/camera/camera-permission";

const browserStorage = (): FlagStorage | null => {
  try {
    return typeof window === "undefined" ? null : window.localStorage;
  } catch {
    return null;
  }
};

/**
 * Whether the camera may be asked for yet (`lib/camera/camera-permission.ts`):
 * `"checking"` while the browser is asked, `"ask"` while the app's own
 * explanation waits for a tap, `"go"` to call `getUserMedia`.
 */
export type CameraConsent = "checking" | "ask" | "go";

export function useCameraConsent() {
  const [state, setState] = useState<CameraConsent>("checking");

  useEffect(() => {
    let cancelled = false;
    const permissions =
      typeof navigator === "undefined"
        ? undefined
        : (navigator.permissions as PermissionsLike | undefined);
    void queryCameraPermission(permissions).then((permission) => {
      if (cancelled) return;
      setState(
        shouldExplainCamera(permission, browserStorage()) ? "ask" : "go",
      );
    });
    return () => {
      cancelled = true;
    };
  }, []);

  /** The person tapped "Turn on the camera". */
  const accept = useCallback(() => setState("go"), []);
  /** A picture arrived: next time, no explanation. */
  const seen = useCallback(() => rememberCameraSeen(browserStorage()), []);

  return { state, accept, seen };
}
