"use client";

import {
  startTransition,
  useCallback,
  useEffect,
  useRef,
  useState,
} from "react";

/**
 * "Esc and back close what is on top" (KIT § 4): quick look, sheet, dialog,
 * popover, pane. Every open overlay registers here, in the order it opened;
 * the last one is on top.
 *
 * - **Back**: opening pushes one history entry at the same URL (Next's app
 *   router keeps its tree in entries pushed this way). Back pops it, and the
 *   popstate closes the top layer. Closing any other way takes the entry
 *   back off — but only while it is still the current one, so a sheet row
 *   that navigates never has its navigation undone.
 * - **Back is asynchronous** (F-167, F-136). A layer that opens while our own
 *   pop is still in flight (one sheet closing as the next opens: ⋯ → Edit)
 *   waits for that pop before it pushes, or the pop would land after the push
 *   and leave the new layer on the old one's entry. A change that must land
 *   on the page's own entry, not the closing layer's (Arrange writing
 *   `?sort=`), waits the same way: `afterHistorySettles`.
 * - **A navigation from inside a layer replaces the layer's entry** rather
 *   than stacking on it, so Back from the next page goes to the page the
 *   sheet was over, not to a dead copy of it.
 * - **A reload keeps the entry but not the layer** (R-91). The next layer to
 *   open there takes that entry over instead of stacking one on it, or closing
 *   it would step back onto a dead copy of the page. With none open once the
 *   page has loaded, or once the last one closes, we step back off what is left
 *   ourselves (VJ-5), so the person's first Back goes to the page before. Only
 *   from an entry at the page's own address, and never on a Back or Forward of
 *   theirs alone: that would make a page ahead unreachable. Nor while a page
 *   they asked for may be loading: Next and the browser drop it when the
 *   history moves (`useLeaveOverlay`, `settleAfterLoad`).
 * - **A refresh rewrites the entry** (VP-1). After a save Next writes its own
 *   state over the current entry, without our mark; at the same address the
 *   mark stays, or closing the layer would leave its entry behind.
 * - **Esc**: Radix and vaul close their own layers on Escape; a layer that
 *   is not one of theirs (`escape: true` — quick look, the desktop pane)
 *   closes on an Escape that reaches the app element (`useAppKeys`), and
 *   only when it is the top layer.
 */
type Layer = {
  readonly id: number;
  readonly close: () => void;
  readonly escape: boolean;
  /** Its history entry is on the stack. */
  pushed: boolean;
};

const STATE_KEY = "caOverlay";
/** The page's address as the overlay opened, beside its id. */
const URL_KEY = "caOverlayUrl";
const stack: Layer[] = [];
/** Never an id from before a reload: those entries are still on the history. */
let nextId = Date.now();
/** Pops we caused ourselves (closing by other means), to be ignored. */
let ownPops = 0;
let listening = false;

/** The entry our last own pop left, to notice one that did not move. */
let poppedFrom: unknown;

const stepBack = (): void => {
  poppedFrom = overlayIdOf(window.history.state);
  ownPops += 1;
  window.history.back();
};

/** Work waiting for our own pops to land (pushes, `afterHistorySettles`). */
let waiting: (() => void)[] = [];
/** Runs what waited, even if a pop we asked for never arrives. */
let settleTimer: ReturnType<typeof setTimeout> | undefined;
const SETTLE_FALLBACK_MS = 400;

const settle = (): void => {
  if (settleTimer !== undefined) clearTimeout(settleTimer);
  settleTimer = undefined;
  const run = waiting;
  waiting = [];
  for (const job of run) job();
};

/** Runs `job` once no pop of ours is in flight. */
const whenSettled = (job: () => void): void => {
  if (ownPops === 0) {
    job();
    return;
  }
  waiting.push(job);
  if (settleTimer === undefined) {
    settleTimer = setTimeout(() => {
      ownPops = 0;
      settle();
    }, SETTLE_FALLBACK_MS);
  }
};

/**
 * Closed layers whose entry was under another layer's when they closed (a
 * confirm and the sheet it sits on, closing together): the entry comes off
 * once the one above it has (LISTS-2).
 */
const buried = new Set<unknown>();

/** Pops a buried entry if it is the current one now. Whether it did. */
const popBuried = (): boolean => {
  if (!buried.delete(overlayIdOf(window.history.state))) return false;
  stepBack();
  return true;
};

const onPopState = (): void => {
  if (ownPops > 0) {
    ownPops -= 1;
    if (ownPops === 0 && !popBuried() && !stepOffDead()) settle();
    return;
  }
  stack.at(-1)?.close();
};

const overlayIdOf = (state: unknown): unknown =>
  (state as Record<string, unknown> | null)?.[STATE_KEY];

const currentEntryIs = (id: number): boolean =>
  typeof window !== "undefined" && overlayIdOf(window.history.state) === id;

/** Whether the current entry is an overlay's that is no longer open. */
const onDeadEntry = (): boolean => {
  const id = overlayIdOf(window.history.state);
  return (
    id !== undefined &&
    !buried.has(id) &&
    !stack.some((layer) => layer.id === id && layer.pushed)
  );
};

/**
 * Steps back off an entry a reload left behind, if that is where we are and
 * nothing is open (VJ-5). Whether it did; the pop then looks again.
 */
const stepOffDead = (): boolean => {
  if (stack.length > 0 || ownPops > 0 || pushTakesEntry() || !onDeadEntry())
    return false;
  const { [URL_KEY]: url } = window.history.state as Record<string, unknown>;
  if (url !== window.location.href) return false;
  // A Back that left us where we were would be asked for without end.
  if (overlayIdOf(window.history.state) === poppedFrom) return false;
  stepBack();
  // If it never lands, the person's next Back is not to be taken for it.
  whenSettled(() => {});
  return true;
};

/** This document has looked for entries from before its load. */
let loadSettled = false;
const settleAfterLoad = (): void => {
  if (loadSettled || typeof window === "undefined") return;
  loadSettled = true;
  // The browser may be loading a page of its own that our Back would cancel
  // (history-1). A tap from before this ran can't be told from one, so then
  // we don't step: the next overlay or page takes the entry instead.
  let browserLeaves = navigator.userActivation?.hasBeenActive === true;
  const onLeave = () => {
    browserLeaves = true;
  };
  // iOS has no `beforeunload`: a link nobody handled is the browser's.
  const onClick = (event: MouseEvent) => {
    if (event.defaultPrevented || !(event.target instanceof Element)) return;
    if (event.target.closest("a[href]") !== null) onLeave();
  };
  window.addEventListener("beforeunload", onLeave);
  window.addEventListener("click", onClick);
  const look = () =>
    setTimeout(() => {
      window.removeEventListener("beforeunload", onLeave);
      window.removeEventListener("click", onClick);
      if (!onOverlayEntry()) return;
      listen();
      if (!browserLeaves) stepOffDead();
    }, 0);
  // Next starts listening in this same commit, so not before the next task;
  // but before the load, so a page opened by then takes the entry (history-2).
  setTimeout(() => {
    if (onOverlayEntry()) listen();
  }, 0);
  if (document.readyState === "complete") look();
  else window.addEventListener("load", look, { once: true });
};

/** The overlay entry a navigation on its way started from (VH-9). */
let leaving: unknown;

/**
 * Call just before a router push or replace. Next adds the new page's entry only once
 * the page has loaded, and drops a navigation still loading when the history
 * moves. So a sheet that navigates and closes must not step back meanwhile: it
 * leaves its entry where it is, and the push takes that entry's place. Returns
 * whether an overlay's entry is being left: then call `overlayLeft` once the
 * navigation is over.
 */
export function leaveFromOverlay(): boolean {
  if (!onOverlayEntry()) return false;
  leaving = overlayIdOf(window.history.state);
  return true;
}

/** Whether a push on its way is about to take the current entry's place. */
export const pushTakesEntry = (): boolean =>
  leaving !== undefined && overlayIdOf(window.history.state) === leaving;

/**
 * The navigation is over. One that never landed left its closed sheet's entry
 * on the history, so that comes off now, as the sheet closing would have.
 */
export function overlayLeft(): void {
  const stranded =
    pushTakesEntry() &&
    // As in `stepOffDead`: a Back that left us here is not asked for again.
    leaving !== poppedFrom &&
    !stack.some((layer) => layer.id === leaving);
  leaving = undefined;
  if (!stranded) return;
  stepBack();
}

/**
 * For whatever navigates (`useNavigate`, `Link`): runs `go`, the navigation to
 * `href`, so that no Back of ours cancels it on its way, and tidies up once it
 * is over. The page already up adds no entry, so its sheet steps back as ever.
 */
export function useLeaveOverlay(): (href: string, go?: () => void) => void {
  // Set in the navigation's own transition, so it commits when that is over.
  const [left, setLeft] = useState(0);
  useEffect(() => {
    if (left > 0) overlayLeft();
  }, [left]);
  return useCallback((href, go) => {
    const { href: here } = window.location;
    if (new URL(href, here).href === here || !leaveFromOverlay()) {
      go?.();
      return;
    }
    startTransition(() => {
      go?.();
      setLeft((n) => n + 1);
    });
  }, []);
}

/** Our own pushes, which the push wrapper lets through as pushes. */
let pushingOwn = false;
let wrappedPush: History["pushState"] | undefined;

const pathnameOf = (url: string | URL | null | undefined): string | null => {
  if (url === null || url === undefined) return null;
  try {
    return new URL(String(url), window.location.href).pathname;
  } catch {
    return null;
  }
};

/**
 * Wraps `history.pushState` (again, if something replaced it since): a push
 * to another page while an overlay's entry is current replaces that entry.
 * And `history.replaceState`: an overlay's entry that Next (`__NA`) writes over
 * at the address it has stays the overlay's (VP-1).
 */
const wrapPush = (): void => {
  const history = window.history;
  if (history.pushState === wrappedPush) return;
  // eslint-disable-next-line @typescript-eslint/unbound-method -- the original is kept to wrap it, and the wrapper calls it with .call(history, ...), which binds this
  const push = history.pushState;
  // eslint-disable-next-line @typescript-eslint/unbound-method -- the original is kept to wrap it, and the wrapper calls it with .call(history, ...), which binds this
  const replace = history.replaceState;
  wrappedPush = function pushState(
    this: History,
    data: unknown,
    unused: string,
    url?: string | URL | null,
  ) {
    const from = overlayIdOf(history.state);
    const leavesOverlay =
      !pushingOwn &&
      from !== undefined &&
      pathnameOf(url) !== null &&
      (from === leaving || pathnameOf(url) !== window.location.pathname);
    return (leavesOverlay ? replace : push).call(history, data, unused, url);
  };
  history.pushState = wrappedPush;
  history.replaceState = function replaceState(
    this: History,
    data: unknown,
    unused: string,
    url?: string | URL | null,
  ) {
    const { href } = window.location;
    const from = overlayIdOf(history.state);
    const stays =
      from !== undefined &&
      (data as { __NA?: boolean } | null)?.__NA === true &&
      overlayIdOf(data) === undefined &&
      new URL(String(url ?? href), href).href === href;
    const kept = stays
      ? {
          ...(data as object | null),
          [STATE_KEY]: from,
          [URL_KEY]: (history.state as Record<string, unknown>)[URL_KEY],
        }
      : data;
    replace.call(history, kept, unused, url);
  };
};

const listen = (): void => {
  if (typeof window === "undefined") return;
  wrapPush();
  if (listening) return;
  listening = true;
  window.addEventListener("popstate", onPopState);
};

/**
 * Runs `change` once the overlay that is closing has taken its entry back
 * off, so a URL change made as a sheet closes (Arrange's `?sort=`) lands on
 * the page's own entry instead of being popped with the sheet's (F-136).
 * Call it right after asking the overlay to close.
 */
export function afterHistorySettles(change: () => void): void {
  if (typeof window === "undefined") {
    change();
    return;
  }
  // The close's effect (and its Back) runs after this event's commit.
  setTimeout(() => whenSettled(change), 0);
}

/** Changes to the page's own entry, waiting for the overlays over it. */
let forPage: (() => void)[] = [];

/**
 * Runs `change` once no overlay is open and the current entry is the page's
 * own, however long that takes (R-45). `afterHistorySettles` waits only for
 * the overlay that is closing: a change that comes later, when an upload ends,
 * may find another one open, and written on its entry it would drop the
 * entry's mark. Left for another page meanwhile, the change is dropped.
 */
export function onPageEntry(change: () => void): void {
  if (typeof window === "undefined") return;
  const page = window.location.pathname;
  const run = () => {
    if (window.location.pathname !== page) return;
    if (stack.length === 0 && !onOverlayEntry()) change();
    else forPage.push(() => afterHistorySettles(run));
  };
  afterHistorySettles(run);
}

/**
 * Whether the current history entry is an overlay's. A navigation made from
 * inside an overlay that stays on the same path replaces that entry (rather
 * than popping it and then pushing, which races Next's own popstate), so
 * Back from the next page goes to the page the overlay was over. Next's
 * push and replace do not carry custom state over, so the entry stops being
 * an overlay's once the navigation lands.
 */
export const onOverlayEntry = (): boolean =>
  typeof window !== "undefined" &&
  overlayIdOf(window.history.state) !== undefined;

/** How many entries on top of the page's own are open overlays'. */
export const overlayEntries = (): number =>
  onOverlayEntry()
    ? Math.max(1, stack.filter((layer) => layer.pushed).length)
    : 0;

/**
 * LB46: goes `steps` back at once, off this page. The overlays open over it
 * go with the page, so the pop closes none of them itself.
 */
export function leavePage(steps: number): void {
  if (listening) {
    ownPops += 1;
    // If it never lands, the person's next Back is not to be taken for it.
    whenSettled(() => {});
  }
  window.history.go(-steps);
}

/** The layer on top, if any. */
export const topLayer = (): Layer | undefined => stack.at(-1);

/** How many overlays are open (for tests and the keys handler). */
export const openLayers = (): number => stack.length;

/**
 * Closes the top layer that answers Escape itself. Returns whether one did.
 * A Radix/vaul layer on top answers its own Escape, so nothing happens here.
 */
export function closeTopOnEscape(): boolean {
  const top = stack.at(-1);
  if (top === undefined || !top.escape) return false;
  top.close();
  return true;
}

/**
 * Registers an overlay while `open`. `close` asks the owner to close it (its
 * `onOpenChange(false)`). `escape: true` for a layer Radix does not manage.
 */
export function useOverlayLayer(
  open: boolean,
  close: () => void,
  { escape: ownEscape = false }: { escape?: boolean } = {},
): void {
  const closeRef = useRef(close);
  closeRef.current = close;

  useEffect(settleAfterLoad, []);

  useEffect(() => {
    if (!open || typeof window === "undefined") return;
    listen();
    const id = nextId;
    nextId += 1;
    const layer: Layer = {
      id,
      close: () => closeRef.current(),
      escape: ownEscape,
      pushed: false,
    };
    stack.push(layer);
    let closed = false;
    whenSettled(() => {
      if (closed) return;
      const takeOver = onDeadEntry();
      layer.pushed = true;
      pushingOwn = true;
      try {
        const state = {
          ...(window.history.state as object | null),
          [STATE_KEY]: id,
          [URL_KEY]: window.location.href,
        };
        if (takeOver) window.history.replaceState(state, "");
        else window.history.pushState(state, "");
      } finally {
        pushingOwn = false;
      }
    });
    return () => {
      closed = true;
      const index = stack.indexOf(layer);
      if (index !== -1) stack.splice(index, 1);
      if (stack.length === 0) {
        const jobs = forPage;
        forPage = [];
        for (const job of jobs) job();
      }
      if (!layer.pushed) return;
      if (currentEntryIs(id)) {
        if (leaving === id) return;
        stepBack();
      } else {
        buried.add(id);
        stepOffDead();
      }
    };
  }, [open, ownEscape]);
}

/** For tests: forget every layer. */
export function resetLayers(): void {
  stack.length = 0;
  buried.clear();
  ownPops = 0;
  leaving = undefined;
  loadSettled = false;
  poppedFrom = undefined;
  waiting = [];
  forPage = [];
  if (settleTimer !== undefined) clearTimeout(settleTimer);
  settleTimer = undefined;
}
