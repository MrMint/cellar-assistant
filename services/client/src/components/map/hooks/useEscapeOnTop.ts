"use client";

import { useCallback, useEffect, useRef } from "react";

/**
 * One Escape closes one layer (KIT § 4, F-211). `close` for a layer that
 * answers Escape itself (`useOverlayLayer(…, { escape: true })`), made to
 * ignore the Escape that closed a sheet opened over it (`sheetOpen`).
 *
 * vaul closes its sheet on the key in the document's capture phase. In a
 * browser React commits that close in a microtask, before the key bubbles to
 * the app element, so by then the sheet's layer is gone and the layer under
 * it is on top: the same Escape closed both. A capture listener on the
 * window, which runs before vaul's, marks an Escape that met the sheet open,
 * and `close` ignores it for the rest of that event. Back and every other
 * way of closing are untouched.
 */
export function useEscapeOnTop(
  sheetOpen: boolean,
  close: () => void,
): () => void {
  const swallowed = useRef(false);
  useEffect(() => {
    if (!sheetOpen || typeof window === "undefined") return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      swallowed.current = true;
      // Cleared once this event (and the microtasks it queued) is done.
      setTimeout(() => {
        swallowed.current = false;
      }, 0);
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [sheetOpen]);
  return useCallback(() => {
    if (swallowed.current) return;
    close();
  }, [close]);
}
