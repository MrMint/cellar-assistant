"use client";

import { useCallback, useState } from "react";

/**
 * Where `destination` already is, just behind this page and its twin. Of the
 * copies an open pane or sheet leaves at its address, the page's own.
 */
const entryBehind = (
  destination: string,
): NavigationHistoryEntry | undefined => {
  // Not in every browser yet: without it, the page is in the history twice.
  const { navigation } = window as { navigation?: Navigation };
  const at = navigation?.currentEntry?.index ?? -1;
  const before = (navigation?.entries() ?? []).slice(0, Math.max(at, 0));
  while (/^\/sign-(in|up)$/.test(pathOf(before.at(-1)))) before.pop();
  const { href } = new URL(destination, window.location.href);
  const other = before.findLastIndex(({ url }) => url !== href);
  return before[other + 1];
};

const pathOf = (entry: NavigationHistoryEntry | undefined): string =>
  entry?.url == null ? "" : new URL(entry.url).pathname;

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
 * XB-2: a page can be up already when its data finds the session over, so it
 * is the entry behind this one. Landing there again would leave it in the
 * history twice; we step back to it instead. The browser loads it anew: its
 * pages are `no-store`, so none is kept from while the viewer was signed out.
 * An entry of this same document would only be moved to, so that one is loaded.
 */
export function useLanding(destination: string): {
  land: () => void;
  landing: boolean;
} {
  const [landing, setLanding] = useState(false);
  const land = useCallback(() => {
    setLanding(true);
    const behind = entryBehind(destination);
    if (behind === undefined) {
      window.location.replace(destination);
      return;
    }
    if (behind.sameDocument) {
      window.addEventListener(
        "popstate",
        () => window.location.replace(destination),
        { once: true },
      );
    }
    window.history.go(
      behind.index - (window.navigation.currentEntry?.index ?? 0),
    );
  }, [destination]);
  return { land, landing };
}
