"use client";

import { useRouter } from "next/navigation";
import { startTransition, useCallback } from "react";
import { invalidatePages } from "@/lib/cache/invalidate-pages";

/**
 * Re-read the server page after a write, in the background (polish
 * performance § 4).
 *
 * A write's result is already on screen (optimistic state, the urql cache, a
 * toast); the refresh only brings the rest of the page into line. So it runs
 * in its own transition, a macrotask after the caller: never inside the
 * caller's own `startTransition` action, where React would hold that
 * action's `isPending` (a button's spinner) until the whole route had
 * re-rendered on the server. A pending state ends when the write answers,
 * not when the page does.
 *
 * The refresh is a Server Action (`invalidatePages`) rather than
 * `router.refresh()`: it re-renders the current page the same way and also
 * empties the client router cache, so a tab visited in the last 30 s
 * (`staleTimes.dynamic`) cannot come back showing its pre-write state. If
 * the action cannot run (offline, a deploy in between), the plain refresh
 * still brings the current page into line.
 */
export function useBackgroundRefresh(): () => void {
  const router = useRouter();
  return useCallback(() => refreshPages(() => router.refresh()), [router]);
}

/**
 * The same refresh for shared code that holds no router; `fallback` runs when
 * the action cannot.
 */
export function refreshPages(fallback?: () => void): void {
  setTimeout(() => {
    startTransition(async () => {
      try {
        await invalidatePages();
      } catch {
        fallback?.();
      }
    });
  }, 0);
}
