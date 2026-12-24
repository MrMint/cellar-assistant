"use client";

import * as nextNavigation from "next/navigation";
import { useLayoutEffect, useSyncExternalStore } from "react";
import { BAR_TABS, litTab, type TabKey } from "./nav";

/**
 * In-app history, per tab session, so AppBar's Back can tell "there is a page
 * of ours behind this one" (`navigate.back()`) from "this is a cold open of a
 * deep link" (go to the declared parent instead of leaving the app — an iOS
 * standalone PWA has no browser Back to rescue the user).
 *
 * The record is a stack of pathnames in `sessionStorage`. A navigation to the
 * entry just below the top is treated as a pop (Back), anything else as a
 * push. It is a heuristic — it cannot see forward navigation or tell a link
 * to the previous page from Back, and it records a `navigate.replace` as a
 * push although the browser has no entry for the replaced page. That last
 * one would strand the user: after a cold-opened form replaces itself with
 * its result, the stack says "two pages", the browser has one, and
 * `navigate.back()` leaves the app (or does nothing in the standalone PWA).
 * So where the browser has the Navigation API (Chromium, Safari 26+), its
 * `canGoBack` — the real session history — can veto the stack.
 */

const KEY = "ca:nav-stack";
const ORIGINS_KEY = "ca:nav-origins";
const LIMIT = 50;

/** The tab each page in the stack was opened from (path → tab). */
export type NavOrigins = Readonly<Record<string, TabKey>>;

const isBarRoot = (path: string): boolean =>
  BAR_TABS.some((tab) => tab.href === path);

/**
 * Pages that light their own tab however they were reached: the makers list
 * and a maker's page light Cellars (Cellars-Shelves § Makers, FI2-22: "the
 * Cellars tab is current on the list and on a maker"), even from search.
 */
const OWN_TAB = /^\/makers(?:[/?#]|$)/;

/**
 * The tab lit on `path` (WALK-2, RA-19 (8)), given the stack and origins as
 * they stood *before* `path` was recorded (or after; both answer the same):
 *
 * - a bar tab's own root, or a page that owns its tab (`OWN_TAB`), lights
 *   that tab;
 * - a page already in the stack (a reload, or Back to it) keeps the tab it
 *   was opened from;
 * - a push keeps the tab lit on the page it was pushed from — so an item
 *   opened from Home's rail lights Home, and `/me` opened from the avatar on
 *   Cellars lights Cellars;
 * - a cold open lights the tab the route is lit as (`litTab`).
 *
 * Pure; exported for tests.
 */
export function originTab(
  path: string,
  stack: readonly string[],
  origins: NavOrigins,
): TabKey | undefined {
  if (isBarRoot(path) || OWN_TAB.test(path)) return litTab(path);
  if (stack.at(-1) === path || stack.at(-2) === path) {
    return origins[path] ?? litTab(path);
  }
  const from = stack.at(-1);
  if (from === undefined) return litTab(path);
  return origins[from] ?? litTab(from) ?? litTab(path);
}

/** The origins after visiting `path` with `stack` before it (pure). */
export function nextNavOrigins(
  stack: readonly string[],
  origins: NavOrigins,
  path: string,
): Record<string, TabKey> {
  const tab = originTab(path, stack, origins);
  const kept = new Set(nextNavStack(stack, path));
  const next: Record<string, TabKey> = {};
  for (const [key, value] of Object.entries(origins)) {
    if (kept.has(key)) next[key] = value;
  }
  if (tab === undefined) delete next[path];
  else next[path] = tab;
  return next;
}

/** The stack after visiting `path` (pure; exported for tests). */
export function nextNavStack(stack: readonly string[], path: string): string[] {
  if (stack.at(-1) === path) return [...stack];
  if (stack.at(-2) === path) return stack.slice(0, -1);
  return [...stack, path].slice(-LIMIT);
}

function read(): string[] {
  try {
    const raw = window.sessionStorage.getItem(KEY);
    const parsed: unknown = raw === null ? [] : JSON.parse(raw);
    return Array.isArray(parsed)
      ? parsed.filter((p): p is string => typeof p === "string")
      : [];
  } catch {
    return [];
  }
}

function write(stack: readonly string[]): void {
  try {
    window.sessionStorage.setItem(KEY, JSON.stringify(stack));
  } catch {
    // Private mode or storage blocked: Back falls back to the parent href.
  }
}

const TAB_KEYS: ReadonlySet<string> = new Set([
  ...BAR_TABS.map((tab) => tab.key),
  "me",
]);

function readOrigins(): NavOrigins {
  try {
    const raw = window.sessionStorage.getItem(ORIGINS_KEY);
    const parsed: unknown = raw === null ? {} : JSON.parse(raw);
    if (parsed === null || typeof parsed !== "object") return {};
    const origins: Record<string, TabKey> = {};
    for (const [key, value] of Object.entries(parsed)) {
      if (typeof value === "string" && TAB_KEYS.has(value)) {
        origins[key] = value as TabKey;
      }
    }
    return origins;
  } catch {
    return {};
  }
}

function writeOrigins(origins: NavOrigins): void {
  try {
    window.sessionStorage.setItem(ORIGINS_KEY, JSON.stringify(origins));
  } catch {
    // Storage blocked: the route's own tab is lit instead.
  }
}

/**
 * The stack as it stands (empty on the server or with storage blocked):
 * `RouteTransition` reads it on `popstate`, before the tracker records the
 * new path, to tell browser Back from Forward.
 */
export function readNavStack(): string[] {
  if (typeof window === "undefined") return [];
  return read();
}

/**
 * Whether this document has recorded a navigation yet. The stack lives in
 * `sessionStorage`, which outlives a full page load, so the first page of a
 * document — a typed URL, a deep link, a reload — finds the last document's
 * stack and origins still there. Only a reload (the path is the stack's top)
 * may keep them; anything else is a cold load (W-3).
 */
let documentRecorded = false;

/**
 * Whether recording `path` is a cold load (pure). `landing` is the path the
 * document was loaded at while nothing has been recorded in it yet, `null`
 * after: a cold load is the landing page itself — typed, a deep link, a
 * cold-opened PWA — unless it is the stack's top, which is a reload and keeps
 * its record, or the document was loaded from the stack's top (`from`, the
 * same-origin referrer's path): a full-document navigation out of the app,
 * which is what Next does for a URL no route matches, so the 404 keeps the
 * tab it was opened from (CEL-50). Every later page was pushed (or popped)
 * inside this document.
 */
export function isColdLoad(
  path: string,
  stack: readonly string[],
  landing: string | null,
  from: string | null = null,
): boolean {
  if (landing !== path || stack.at(-1) === path) return false;
  return from === null || from !== stack.at(-1);
}

/** The landing path while this document has recorded nothing, else `null`. */
const landingPath = (): string | null =>
  documentRecorded ? null : window.location.pathname;

/** The path of the page that loaded this document, if it was this app's. */
const referrerPath = (): string | null => {
  try {
    const url = new URL(document.referrer);
    return url.origin === window.location.origin ? url.pathname : null;
  } catch {
    return null;
  }
};

/** Set whether this document has recorded a page (tests only). */
export function setDocumentRecordedForTests(recorded: boolean): void {
  documentRecorded = recorded;
}

/**
 * Record one navigation (used by the tracker; exported for tests). A cold
 * load starts a fresh stack at `path`, lit as the route's own tab, so a stale
 * origin from an earlier visit never lights the wrong tab (W-3).
 */
export function recordNavigation(path: string): void {
  const stored = read();
  const cold = isColdLoad(path, stored, landingPath(), referrerPath());
  documentRecorded = true;
  const stack = cold ? [] : stored;
  writeOrigins(nextNavOrigins(stack, cold ? {} : readOrigins(), path));
  write(nextNavStack(stack, path));
}

/**
 * The tab lit on `path` in this tab session: the route's own tab on the
 * server or with storage blocked, the origin (`originTab`) in the browser.
 */
export function litTabFor(path: string): TabKey | undefined {
  if (typeof window === "undefined") return litTab(path);
  const stack = read();
  if (isColdLoad(path, stack, landingPath(), referrerPath())) {
    return litTab(path);
  }
  return originTab(path, stack, readOrigins());
}

/**
 * A list's map (`/map?list=<id>`, L40) is a page of that list: it lights
 * Lists, wherever it was opened from (H5-93). The bare `/map` is Map's root.
 * Pure; `search` is `location.search`. Exported for tests.
 */
export function listMapTab(path: string, search: string): TabKey | undefined {
  if (path !== "/map") return undefined;
  return new URLSearchParams(search).get("list") ? "lists" : undefined;
}

/**
 * Re-read the lit tab when the URL's query changes without a new pathname
 * (`/map` → `/map?list=`): `usePathname` does not change, so nothing else
 * re-renders the bar. The Navigation API reports pushes and replaces;
 * `popstate` covers Back and Forward where it is missing.
 */
function subscribeToEntries(onChange: () => void): () => void {
  if (typeof window === "undefined") return () => {};
  const navigation = (window as { navigation?: EventTarget }).navigation;
  navigation?.addEventListener?.("currententrychange", onChange);
  window.addEventListener("popstate", onChange);
  return () => {
    navigation?.removeEventListener?.("currententrychange", onChange);
    window.removeEventListener("popstate", onChange);
  };
}

/**
 * The lit tab for `pathname`, read during render — before the tracker
 * records the route, which `originTab` allows for. The server (and the
 * hydrating render) draws the route's own tab; the browser then corrects it
 * to the origin without a hydration mismatch.
 */
export function useLitTab(pathname: string): TabKey | undefined {
  const key = useSyncExternalStore(
    subscribeToEntries,
    () =>
      listMapTab(pathname, window.location.search) ?? litTabFor(pathname) ?? "",
    () => litTab(pathname) ?? "",
  );
  return key === "" ? undefined : key;
}

/**
 * The page the person was on before they opened `path` — the nearest entry
 * below the top of the stack that is not `path` itself — or `null` on a cold
 * open. For a full-screen sheet with a URL of its own (`/search`, X10),
 * whose Close returns to where it was opened from however many queries were
 * typed inside it.
 */
export function previousPathOutside(path: string): string | null {
  if (typeof window === "undefined") return null;
  const stack = read();
  for (let index = stack.length - 1; index >= 0; index -= 1) {
    const entry = stack[index];
    if (entry !== undefined && entry !== path) return entry;
  }
  return null;
}

/** Whether an in-app page sits behind the current one. */
export function canGoBack(): boolean {
  if (typeof window === "undefined") return false;
  const navigation = (window as { navigation?: { canGoBack?: unknown } })
    .navigation;
  if (navigation?.canGoBack === false) return false;
  return read().length > 1;
}

/** The page Back goes to: how far behind it is, and its path if known. */
export type PageBehind = {
  readonly steps: number;
  /** Null where the browser can't say (no Navigation API). */
  readonly path: string | null;
};

type SessionEntries = {
  readonly currentEntry?: { readonly index: number } | null;
  readonly entries?: () => readonly { readonly url: string | null }[];
};

/**
 * The nearest entry behind this one that is another page, or null when no
 * page of ours is (LB46). Read from the browser's own history: an open pane,
 * a sheet and a filter have entries at this page's address, which are stepped
 * over, and the stack above can't tell a link to the last page from Back
 * (R-554). `overlays` is how many entries open overlays hold, for a browser
 * that can't list its entries. `samePath` counts an entry at this page's
 * address as a page: a view of a page is at the page's own path.
 */
export function pageBehind(
  overlays: number,
  samePath = false,
): PageBehind | null {
  if (!canGoBack()) return null;
  const { navigation } = window as { navigation?: SessionEntries };
  const index = navigation?.currentEntry?.index;
  const entries = navigation?.entries?.();
  if (index === undefined || index < 0 || entries === undefined)
    return { steps: overlays + 1, path: null };
  const here = window.location.pathname;
  for (let at = index - 1 - (samePath ? overlays : 0); at >= 0; at -= 1) {
    const url = entries[at]?.url;
    const path = url ? new URL(url).pathname : null;
    if (samePath || path !== here) return { steps: index - at, path };
  }
  return null;
}

/** Mount once inside the shell: records every pathname change. */
export function useNavHistoryTracker(): void {
  // Off the namespace: a test's partial `next/navigation` mock may lack it.
  const pathname = (
    nextNavigation as Partial<typeof nextNavigation>
  ).usePathname?.();
  // A layout effect, not a passive one: React holds passive effects back
  // until a View Transition finishes, so a Back during the slide would read a
  // stack without this page and play no motion (E-6, W-9).
  useLayoutEffect(() => {
    if (pathname) recordNavigation(pathname);
  }, [pathname]);
}
