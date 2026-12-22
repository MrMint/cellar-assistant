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
 *   enough to hold it, checked each frame for up to five seconds, since a
 *   page can show its skeleton that long (V3-3). It never lands partway: a
 *   page that stays too short starts at the top. Any scroll, touch, wheel,
 *   press or key ends the wait, and so does an open sheet.
 * - **Reload**: puts this history entry's own offset back (`HERE_KEY`), not
 *   an older visit's to the same URL. A `#hash` wins over it.
 * - **Push**: starts at the top. Replace (a filter, a tab inside a page)
 *   leaves the scroll where it is.
 */

export const SCROLL_STORE_KEY = "ca-scroll-positions";
/** How many pages' offsets a tab keeps. */
export const SCROLL_STORE_LIMIT = 50;
/** The offset of the entry on screen, for a reload: `[key, top]`. */
export const SCROLL_HERE_KEY = "ca-scroll-here";
/** How long a restore waits for the page to grow tall enough. */
export const RESTORE_GIVE_UP_MS = 5000;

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

/** The offset the entry on screen was last at, if it is `key`; else null. */
export function readHere(storage: Storage | null, key: string): number | null {
  try {
    const parsed: unknown = JSON.parse(
      storage?.getItem(SCROLL_HERE_KEY) ?? "null",
    );
    return Array.isArray(parsed) &&
      parsed[0] === key &&
      typeof parsed[1] === "number"
      ? parsed[1]
      : null;
  } catch {
    return null;
  }
}

function saveHere(storage: Storage | null, key: string, top: number): void {
  try {
    storage?.setItem(SCROLL_HERE_KEY, JSON.stringify([key, Math.round(top)]));
  } catch {
    // Quota or a private window: a reload starts at the top.
  }
}

/** What a location change does to the scroller. */
export type ScrollAction =
  { kind: "restore"; top: number } | { kind: "top" } | { kind: "keep" };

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

const PERSON_EVENTS = ["touchstart", "wheel", "pointerdown", "keydown"];

const sheetOpen = () =>
  document.querySelector('[role="dialog"][data-state="open"]') !== null;

/**
 * After a restore, keep the browser's scroll anchoring off until the person
 * acts or the wait would have ended: what is still arriving above (a
 * skeleton growing into rows) moved the offset just put back.
 */
function holdStill(el: HTMLElement, started: number): void {
  el.style.overflowAnchor = "none";
  const release = () => {
    clearTimeout(timer);
    el.style.overflowAnchor = "";
    for (const type of PERSON_EVENTS)
      window.removeEventListener(type, release, true);
  };
  const timer = setTimeout(
    release,
    Math.max(0, RESTORE_GIVE_UP_MS - (performance.now() - started)),
  );
  for (const type of PERSON_EVENTS)
    window.addEventListener(type, release, { capture: true, passive: true });
}

/**
 * Put `top` back once the scroller can hold it: now, or on a later frame. It
 * waits at the top and never lands partway. The person's first scroll, touch,
 * wheel, press or key ends it, as do an open sheet and `RESTORE_GIVE_UP_MS`.
 * `onEnd` runs once however it ends; the answer cancels it.
 */
export function restoreWhenTall(
  el: HTMLElement,
  top: number,
  onEnd: () => void = () => {},
): () => void {
  const started = performance.now();
  let frame = 0;
  let ended = false;
  const end = () => {
    if (ended) return;
    ended = true;
    if (frame !== 0) cancelAnimationFrame(frame);
    for (const type of PERSON_EVENTS)
      window.removeEventListener(type, end, true);
    el.removeEventListener("scroll", onScroll);
    onEnd();
  };
  // The wait holds the scroller at 0, so an offset is someone's scroll.
  const onScroll = () => {
    if (el.scrollTop > 0) end();
  };
  const attempt = () => {
    frame = 0;
    if (sheetOpen()) return end();
    if (el.scrollHeight - el.clientHeight >= top) {
      end();
      el.scrollTop = top;
      holdStill(el, started);
      return;
    }
    if (performance.now() - started >= RESTORE_GIVE_UP_MS) return end();
    frame = requestAnimationFrame(attempt);
  };
  for (const type of PERSON_EVENTS)
    window.addEventListener(type, end, { capture: true, passive: true });
  attempt();
  if (!ended) {
    // What the last page left behind, cut to this one's height, is no place.
    el.scrollTop = 0;
    el.addEventListener("scroll", onScroll, { passive: true });
  }
  return end;
}

/** This document was reloaded, asked once: only the first page restores. */
let reloadAsked = false;
function takeReload(): boolean {
  if (reloadAsked) return false;
  reloadAsked = true;
  const [entry] = performance.getEntriesByType(
    "navigation",
  ) as PerformanceNavigationTiming[];
  return entry?.type === "reload" && window.location.hash === "";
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
  /** A restore is waiting: where the scroller is now is not the person's. */
  const waiting = useRef(false);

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
        if (key === null || key !== here || waiting.current) return;
        saveScroll(sessionStore(), key, el.scrollTop);
        saveHere(sessionStore(), key, el.scrollTop);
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
    const storage = sessionStore();
    const navigation = takeNavigationType();
    const reloaded = takeReload() && navigation === null;
    const action = reloaded
      ? scrollActionFor("traverse", readHere(storage, key))
      : scrollActionFor(navigation, readScroll(storage, key));
    if (action.kind === "top") el.scrollTop = 0;
    if (action.kind !== "restore") {
      saveHere(storage, key, el.scrollTop);
      return;
    }
    saveHere(storage, key, action.top);
    waiting.current = true;
    return restoreWhenTall(el, action.top, () => {
      waiting.current = false;
    });
  }, [scrollerRef, pathname, search]);
}
