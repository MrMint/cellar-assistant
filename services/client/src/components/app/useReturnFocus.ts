"use client";

import { useCallback, useLayoutEffect, useRef } from "react";

/**
 * Hands focus back to whatever opened a modal once it closes.
 *
 * Radix `Dialog` (and vaul, which is built on it) returns focus only to its
 * own `DialogTrigger`: its close handler prevents the focus scope's restore
 * and focuses `triggerRef`, which is null for every controlled modal here —
 * `ResponsiveDialog`, `BottomSheet` and `ConfirmSheet` take `open`, not a
 * trigger. So closing one dropped focus on `<body>`, measured in Chromium on
 * the lane for the check-in friend picker, phone and desktop alike.
 *
 * The opener is read in a layout effect when `open` turns true, which runs
 * before the focus scope's own (passive) mount effect moves focus inside.
 * Pass the returned handler as the content's `onCloseAutoFocus`; it does
 * nothing (Radix's default runs) when no opener is left in the document.
 *
 * FR-24 (F-251, F-253): an opener is often gone by the time the modal
 * closes, so each opener carries where to go instead, in order:
 * - the element itself, while it is still in the document;
 * - the trigger of the popup it sat in (a menu item in item More or Map
 *   options: the popup closed, its trigger stayed), found as the
 *   `[aria-haspopup][aria-controls]` element naming one of its ancestors;
 * - the opener of the modal it sat in (Type it opened from Add, which
 *   closed: focus goes back to what opened Add).
 * And when focus is on `<body>` at open because the focused control was
 * just removed (the menu item unmounted as it opened this), that control
 * still counts as the opener.
 */
export type Opener = {
  readonly element: HTMLElement;
  /** The trigger of the popup `element` sat in, if any. */
  readonly trigger: HTMLElement | null;
  /** The opener of the modal that was on top when `element` took focus. */
  readonly outer: Opener | null;
};

/** The modals open now, innermost last (each one's opener, or null). */
const openModals: { opener: Opener | null }[] = [];
/** The last control to take focus, with where it stood when it did. */
let lastFocused: Opener | null = null;
let listening = false;

const topOpener = (): Opener | null => openModals.at(-1)?.opener ?? null;

/** The trigger of the popup (menu, popover) `element` sits in, if any. */
export function popupTrigger(element: Element): HTMLElement | null {
  for (
    let node: Element | null = element;
    node !== null;
    node = node.parentElement
  ) {
    if (node.id === "") continue;
    const trigger = document.querySelector(
      `[aria-controls="${CSS.escape(node.id)}"][aria-haspopup]:not([aria-haspopup="false"])`,
    );
    if (trigger instanceof HTMLElement && !node.contains(trigger)) {
      return trigger;
    }
  }
  return null;
}

const openerOf = (element: HTMLElement): Opener => ({
  element,
  trigger: popupTrigger(element),
  outer: topOpener(),
});

function listen() {
  if (listening || typeof document === "undefined") return;
  listening = true;
  document.addEventListener(
    "focusin",
    (event) => {
      const target = event.target;
      if (target instanceof HTMLElement && target !== document.body) {
        lastFocused = openerOf(target);
      }
    },
    true,
  );
}

/** Who opened a modal opening now: the focused control, or the one just removed. */
export function currentOpener(): Opener | null {
  const active = document.activeElement;
  if (active instanceof HTMLElement && active !== document.body) {
    return lastFocused?.element === active ? lastFocused : openerOf(active);
  }
  // Focus fell to <body> because the focused control left the document (a
  // menu item unmounting as it opened this). A control still in the
  // document lost focus to a click elsewhere: that is no opener.
  if (lastFocused !== null && !lastFocused.element.isConnected) {
    return lastFocused;
  }
  return null;
}

/** Where focus goes back to: the first of the opener's places still here. */
export function returnTarget(opener: Opener | null): HTMLElement | null {
  for (let at = opener; at !== null; at = at.outer) {
    if (at.element.isConnected) return at.element;
    if (at.trigger?.isConnected) return at.trigger;
  }
  return null;
}

listen();

export function useReturnFocus(open: boolean): (event: Event) => void {
  const opener = useRef<Opener | null>(null);
  // Set once focus has been handed back for this open: a second call (the
  // sheet hands it back as it closes, then its focus scope unmounts) keeps
  // Radix's own restore from moving it again.
  const returned = useRef(false);

  useLayoutEffect(() => {
    listen();
    if (!open) return;
    const entry = { opener: currentOpener() };
    opener.current = entry.opener;
    returned.current = false;
    openModals.push(entry);
    return () => {
      const index = openModals.indexOf(entry);
      if (index !== -1) openModals.splice(index, 1);
    };
  }, [open]);

  return useCallback((event: Event) => {
    if (returned.current) {
      event.preventDefault();
      return;
    }
    const element = returnTarget(opener.current);
    opener.current = null;
    if (element === null) return;
    returned.current = true;
    event.preventDefault();
    element.focus({ preventScroll: true });
  }, []);
}
