/**
 * A list's search, pulled down from the top (LST-6, LST-35).
 *
 * A pull only reveals the field; it never focuses it, so the phone keyboard
 * opens only when the field is tapped. The "/" key is a deliberate keyboard
 * act, so it reveals the field and focuses it.
 *
 * A field a pull revealed, left empty and never focused, closes once it has
 * scrolled out of view, and the scroller is moved back by whatever part of
 * its height the browser's own scroll anchoring did not, so the rows don't
 * jump. A focused field that is left empty closes on blur, as
 * before.
 */
import {
  type RefObject,
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { feedback } from "@/lib/feedback";

/** A pull this far past the top reveals the search (LST-6). */
export const PULL_TO_SEARCH_PX = 56;

/**
 * A touch that lands this soon after the scroller last moved is catching a
 * fling or the rubber band at the top, not starting a pull.
 */
export const SETTLE_MS = 200;

export interface PullToSearch {
  open: boolean;
  /** The field's wrapper: measured to tell when it has scrolled away. */
  fieldRef: RefObject<HTMLDivElement | null>;
  inputRef: RefObject<HTMLInputElement | null>;
  /** The field's blur: an empty field closes. */
  onBlur: () => void;
}

export function usePullToSearch(
  pageRef: RefObject<HTMLElement | null>,
  enabled: boolean,
  query: string,
): PullToSearch {
  const [open, setOpen] = useState(false);
  const fieldRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const focusOnOpen = useRef(false);
  const queryRef = useRef(query);
  queryRef.current = query;
  const openRef = useRef(open);
  openRef.current = open;
  // The height to take back from the scroller when a scrolled-away field
  // closes, and its scrollTop just before, applied before paint.
  const giveBack = useRef<{
    scroller: Element;
    px: number;
    before: number;
  } | null>(null);

  useEffect(() => {
    const page = pageRef.current;
    if (page === null || !enabled) return;
    const scroller =
      page.closest<HTMLElement>("[data-app-scroller]") ??
      document.scrollingElement;
    const scrollTop = () => scroller?.scrollTop ?? 0;
    let from: { x: number; y: number } | null = null;
    let lastScroll = Number.NEGATIVE_INFINITY;

    const onStart = (event: TouchEvent) => {
      const touch = event.touches[0];
      // At rest at the very top: not mid-fling, not rubber-banding (iOS
      // reports a negative scrollTop there), and one finger.
      from =
        touch !== undefined &&
        event.touches.length === 1 &&
        scrollTop() === 0 &&
        performance.now() - lastScroll >= SETTLE_MS
          ? { x: touch.clientX, y: touch.clientY }
          : null;
    };
    const onMove = (event: TouchEvent) => {
      if (from === null) return;
      const touch = event.touches[0];
      // The list moved under the finger: this is a scroll, not a pull.
      if (touch === undefined || scrollTop() > 0) {
        from = null;
        return;
      }
      const dy = touch.clientY - from.y;
      const dx = Math.abs(touch.clientX - from.x);
      if (dy > PULL_TO_SEARCH_PX && dx < dy) {
        from = null;
        feedback("detent");
        setOpen(true);
      }
    };
    const onEnd = () => {
      from = null;
    };
    const onScroll = () => {
      lastScroll = performance.now();
      // A revealed field nobody used goes once it has scrolled out of view.
      const field = fieldRef.current;
      if (
        !openRef.current ||
        field === null ||
        queryRef.current !== "" ||
        document.activeElement === inputRef.current
      )
        return;
      const top =
        scroller instanceof HTMLElement &&
        scroller !== document.scrollingElement
          ? scroller.getBoundingClientRect().top
          : 0;
      const rect = field.getBoundingClientRect();
      if (rect.bottom > top) return;
      if (scroller !== null) {
        // The field and the gap after it: where the next block starts.
        const next = field.nextElementSibling?.getBoundingClientRect().top;
        const px = next === undefined ? field.offsetHeight : next - rect.top;
        giveBack.current = { scroller, px, before: scroller.scrollTop };
      }
      setOpen(false);
    };
    // "/" opens it from a keyboard, as on the web at large, and focuses it.
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== "/" || event.metaKey || event.ctrlKey) return;
      const target = event.target;
      if (
        target instanceof Element &&
        target.closest("input, textarea, [contenteditable='true']") !== null
      )
        return;
      // F-92: this list's search, not the app's as well. The app's keys
      // listen further down the path, so the capture phase stops them.
      event.preventDefault();
      event.stopPropagation();
      if (inputRef.current !== null) {
        inputRef.current.focus();
        return;
      }
      focusOnOpen.current = true;
      setOpen(true);
    };
    const scrollTarget: EventTarget | null =
      scroller === document.scrollingElement ? window : scroller;
    page.addEventListener("touchstart", onStart, { passive: true });
    page.addEventListener("touchmove", onMove, { passive: true });
    page.addEventListener("touchend", onEnd, { passive: true });
    page.addEventListener("touchcancel", onEnd, { passive: true });
    scrollTarget?.addEventListener("scroll", onScroll, { passive: true });
    window.addEventListener("keydown", onKey, true);
    return () => {
      page.removeEventListener("touchstart", onStart);
      page.removeEventListener("touchmove", onMove);
      page.removeEventListener("touchend", onEnd);
      page.removeEventListener("touchcancel", onEnd);
      scrollTarget?.removeEventListener("scroll", onScroll);
      window.removeEventListener("keydown", onKey, true);
    };
  }, [pageRef, enabled]);

  // Only the "/" path asks for focus; a pull never does.
  useEffect(() => {
    if (!open || !focusOnOpen.current) return;
    focusOnOpen.current = false;
    inputRef.current?.focus();
  }, [open]);

  useLayoutEffect(() => {
    if (open) return;
    const back = giveBack.current;
    giveBack.current = null;
    if (back === null) return;
    // Reading scrollTop forces layout, so a browser that anchors scrolling
    // (Chromium, `overflow-anchor: auto`) has already moved it back. Take
    // back only what it did not, so the rows never move twice.
    const after = back.scroller.scrollTop;
    const remaining = back.px - (back.before - after);
    if (remaining > 1) back.scroller.scrollTop = after - remaining;
  }, [open]);

  const onBlur = useCallback(() => {
    if (queryRef.current === "") setOpen(false);
  }, []);

  return { open, fieldRef, inputRef, onBlur };
}
