import { type RefObject, useEffect, useLayoutEffect, useRef } from "react";
import { type NavigationType, takeNavigationType } from "./traverse-transition";

/**
 * Back puts every list where you left it (perf audit 2026-11-29, finding 7).
 *
 * The page scrolls inside the shell's `<main data-app-scroller>`, not the
 * window, so neither the browser's nor Next's scroll restoration reaches it.
 * The shell does it instead, for every route at once:
 *
 * - **Save**: each scroll of the scroller records its `scrollTop` under the
 *   page's key, pathname plus search. A scroll event whose URL no longer
 *   matches the page the shell last settled on is skipped: that is the swap
 *   itself clamping the old offset to the new page's height, not the person.
 *   Positions live in a small LRU map in `sessionStorage` (one tab's
 *   history), so a chain of Backs finds each page's own position, which the
 *   old single-slot `scroll-restore` key could not.
 * - **Restore**: after a history traversal (`onRouterTransitionStart`'s
 *   `"traverse"`), the saved offset is applied once the page is tall
 *   enough to hold it, checked each frame for up to a second, since a
 *   streamed section can land after the commit. A touch or wheel stops the
 *   attempt, so it never fights the person.
 * - **Push**: starts at the top. Replace (a filter, a tab inside a page)
 *   leaves the scroll where it is.
 */

export const SCROLL_STORE_KEY = "ca-scroll-positions";
/** How many pages' offsets a tab keeps. */
export const SCROLL_STORE_LIMIT = 50;
/** How long a restore waits for the page to grow tall enough. */
export const RESTORE_GIVE_UP_MS = 1000;

type Entry = [key: string, top: number];

/** A page's key: its pathname plus its search, as the URL shows them. */
export function scrollKey(pathname: string, search: string): string {
  return search === "" || search === "?" ? pathname : `${pathname}${search}`;
}

function readEntries(storage: Storage | null): Entry[] {
  if (storage === null) return [];
  try {
    const parsed: unknown = JSON.parse(
      storage.getItem(SCROLL_STORE_KEY) ?? "[]",
    );
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (entry): entry is Entry =>
        Array.isArray(entry) &&
        typeof entry[0] === "string" &&
        typeof entry[1] === "number" &&
        Number.isFinite(entry[1]),
    );
  } catch {
    return [];
  }
}

/** The offset saved for `key`, or null. */
export function readScroll(
  storage: Storage | null,
  key: string,
): number | null {
  return readEntries(storage).find(([k]) => k === key)?.[1] ?? null;
}

/**
 * Save `top` for `key` as the most recent entry, dropping the oldest past
 * `limit`. Storage that is full or blocked is a lost position, never an error.
 */
export function saveScroll(
  storage: Storage | null,
  key: string,
  top: number,
  limit = SCROLL_STORE_LIMIT,
): void {
  if (storage === null) return;
  const rest = readEntries(storage).filter(([k]) => k !== key);
  const next: Entry[] = [...rest, [key, Math.max(0, Math.round(top))]];
  try {
    storage.setItem(
      SCROLL_STORE_KEY,
      JSON.stringify(next.slice(Math.max(0, next.length - limit))),
    );
  } catch {
    // Quota or a private window: this position is not kept.
  }
}

/** What a location change does to the scroller. */
export type ScrollAction =
  | { kind: "restore"; top: number }
  | { kind: "top" }
  | { kind: "keep" };

export function scrollActionFor(
  navigation: NavigationType | null,
  saved: number | null,
): ScrollAction {
  if (navigation === "traverse") {
    return saved !== null && saved > 0
      ? { kind: "restore", top: saved }
      : { kind: "top" };
  }
  if (navigation === "push") return { kind: "top" };
  // A replace, or a change with no router navigation (first load).
  return { kind: "keep" };
}

/**
 * One restore attempt: apply `top` when the scroller can hold it; after
 * `RESTORE_GIVE_UP_MS`, apply as much as it can and stop.
 */
export function restoreStep(
  el: Pick<HTMLElement, "scrollHeight" | "clientHeight" | "scrollTop">,
  top: number,
  elapsedMs: number,
): "done" | "retry" {
  const room = el.scrollHeight - el.clientHeight;
  if (room >= top) {
    el.scrollTop = top;
    return "done";
  }
  if (elapsedMs >= RESTORE_GIVE_UP_MS) {
    el.scrollTop = Math.max(0, room);
    return "done";
  }
  return "retry";
}

function sessionStore(): Storage | null {
  try {
    return typeof window === "undefined" ? null : window.sessionStorage;
  } catch {
    return null;
  }
}

/**
 * The shell's restore, on its scroller. `pathname` and `search` are the
 * router's (`usePathname`, `useSearchParams`), so the effect runs once per
 * location change, after the new page has committed.
 */
export function useShellScrollRestore(
  scrollerRef: RefObject<HTMLElement | null>,
  pathname: string,
  search: string,
): void {
  /** The page the scroller is showing, once the shell has settled on it. */
  const settledKey = useRef<string | null>(null);

  // Save: every scroll, under the settled page's key.
  useEffect(() => {
    const el = scrollerRef.current;
    if (el === null) return;
    let frame = 0;
    const onScroll = () => {
      if (frame !== 0) return;
      frame = requestAnimationFrame(() => {
        frame = 0;
        const key = settledKey.current;
        const here = scrollKey(
          window.location.pathname,
          window.location.search,
        );
        if (key === null || key !== here) return;
        saveScroll(sessionStore(), key, el.scrollTop);
      });
    };
    el.addEventListener("scroll", onScroll, { passive: true });
    return () => {
      el.removeEventListener("scroll", onScroll);
      if (frame !== 0) cancelAnimationFrame(frame);
    };
  }, [scrollerRef]);

  // Restore or reset: once per location change, before paint, so the route
  // transition's new snapshot already holds the right offset.
  useLayoutEffect(() => {
    const el = scrollerRef.current;
    const key = scrollKey(pathname, search);
    settledKey.current = key;
    if (el === null) return;
    const action = scrollActionFor(
      takeNavigationType(),
      readScroll(sessionStore(), key),
    );
    if (action.kind === "top") {
      el.scrollTop = 0;
      return;
    }
    if (action.kind === "keep") return;

    const started = performance.now();
    let frame = 0;
    let stopped = false;
    const stop = () => {
      stopped = true;
      if (frame !== 0) cancelAnimationFrame(frame);
    };
    const attempt = () => {
      frame = 0;
      if (stopped) return;
      if (
        restoreStep(el, action.top, performance.now() - started) === "retry"
      ) {
        frame = requestAnimationFrame(attempt);
      }
    };
    attempt();
    // The person scrolling first wins.
    el.addEventListener("touchstart", stop, { passive: true, once: true });
    el.addEventListener("wheel", stop, { passive: true, once: true });
    return () => {
      stop();
      el.removeEventListener("touchstart", stop);
      el.removeEventListener("wheel", stop);
    };
  }, [scrollerRef, pathname, search]);
}
