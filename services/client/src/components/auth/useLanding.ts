"use client";

import { useCallback, useState } from "react";

/**
 * Leaving the sign-in or sign-up page for where the viewer lands (X01).
 *
 * A full page load. The router remembers where each link led while the viewer
 * was signed out, which was here, and `router.refresh()` does not forget it:
 * moving to such a page went round between the two for good, on an empty page
 * (R-267). Nothing short of a load clears that memory from the browser.
 *
 * `landing` stays true until the page is gone, so the form keeps its spinner
 * the whole way (shell-2). `replace`, so Back does not walk into the sign-in
 * page behind a live session and bounce straight forward again.
 *
 * R-310: never a step back to the page's own entry, though that leaves it in
 * the history twice (XB-2). The browser may show that entry as it was, from
 * its back/forward cache or its HTTP cache: signed out, or somebody else's.
 */
export function useLanding(destination: string): {
  land: () => void;
  landing: boolean;
} {
  const [landing, setLanding] = useState(false);
  const land = useCallback(() => {
    setLanding(true);
    window.location.replace(destination);
  }, [destination]);
  return { land, landing };
}
