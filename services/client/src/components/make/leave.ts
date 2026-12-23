import { useLayoutEffect, useMemo, useRef } from "react";
import { canGoBack } from "@/components/app/nav-history";
import type { Navigate } from "@/components/app/useNavigate";
import { invalidatePages } from "@/lib/cache/invalidate-pages";

/**
 * Leave a full-screen surface (Make mode, the recap deck) the way it was
 * entered: history Back when an in-app page sits behind it, so the surface
 * does not stay in the stack for the next Back to re-enter (CR-6), and a
 * `replace` to its parent on a cold open, which leaves nothing behind either.
 */
export function leaveTo(
  navigate: Navigate,
  fallback: string,
  hasHistory: boolean = canGoBack(),
): void {
  if (hasHistory) navigate.back({ kind: "back" });
  else navigate.replace(fallback, { kind: "back" });
}

/**
 * {@link leaveTo} after a save, with the page behind asked for afresh: Back
 * shows the router's kept copy, from before the save. The refresh waits for
 * the traversal, because a Server Action in flight cancels a `back()`.
 */
export function leaveSaved(
  navigate: Navigate,
  fallback: string,
  hasHistory: boolean = canGoBack(),
): void {
  if (hasHistory) refreshBehind();
  leaveTo(navigate, fallback, hasHistory);
  if (!hasHistory) refresh();
}

const refresh = () => void invalidatePages().catch(() => {});
/** Once the page behind is the one shown. */
const refreshBehind = () =>
  window.addEventListener("popstate", () => setTimeout(refresh, 0), {
    once: true,
  });

/** What became of a page since: `again` is left, and opened once more. */
export type Since = "here" | "leaving" | "gone" | "again";

export type Showing = {
  /** As a save starts: asked at its answer. */
  readonly begin: () => () => Since;
  /** The page is being left: false when it already was. */
  readonly leave: () => boolean;
};

/**
 * LB49: whether the page is the one it was when a save started. Next keeps a
 * left page mounted but hidden, which runs its effects' cleanups, and the
 * address changes before that.
 */
export function useShowing(): Showing {
  const now = useRef({ time: 0, shown: false, left: false });
  useLayoutEffect(() => {
    now.current = { time: now.current.time + 1, shown: true, left: false };
    return () => {
      now.current.shown = false;
    };
  }, []);
  return useMemo(
    () => ({
      begin: () => {
        const { time } = now.current;
        const { pathname } = window.location;
        return () => {
          const { shown, left } = now.current;
          if (!shown) return "gone";
          if (now.current.time !== time) return "again";
          return left || window.location.pathname !== pathname
            ? "leaving"
            : "here";
        };
      },
      leave: () => {
        if (now.current.left) return false;
        const leaving = now.current;
        const { pathname } = window.location;
        leaving.left = true;
        // Back only took a sheet's entry off: still here, to be left again.
        window.addEventListener(
          "popstate",
          () => {
            if (window.location.pathname === pathname) leaving.left = false;
          },
          { once: true },
        );
        return true;
      },
    }),
    [],
  );
}

/**
 * An edit page's ways out, one of which is taken once (LB49): `leave` is its
 * Close, and what `begin` gives as a save starts leaves when it is saved. Left
 * meanwhile, that only has the page behind asked for afresh.
 */
export function useLeaveOnce(navigate: Navigate): {
  readonly leave: (fallback: string) => void;
  readonly begin: () => (fallback: string) => void;
} {
  const showing = useShowing();
  return useMemo(
    () => ({
      leave: (fallback) => {
        if (showing.leave()) leaveTo(navigate, fallback);
      },
      begin: () => {
        const since = showing.begin();
        const { pathname } = window.location;
        return (fallback) => {
          if (since() === "here") {
            showing.leave();
            leaveSaved(navigate, fallback);
          } else if (window.location.pathname === pathname && canGoBack()) {
            refreshBehind();
          } else refresh();
        };
      },
    }),
    [navigate, showing],
  );
}
