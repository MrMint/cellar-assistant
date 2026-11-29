"use client";

import {
  type ChangeEvent,
  type KeyboardEvent,
  type MouseEvent,
  type PointerEvent,
  useCallback,
  useId,
  useRef,
  useState,
} from "react";
import { gesture } from "@/lib/motion";
import {
  normalizeRating,
  RATING_MIN,
  ratingAtFraction,
  ratingForKey,
  tapStar,
} from "./rating";

export type UseStarRatingInputOptions = {
  value: number | null | undefined;
  onChange: (value: number) => void;
  /** Clears the rating (a recipe review may be text only). */
  onClear?: () => void;
  disabled?: boolean;
  /** Each new value a drag passes over, before it is let go (a tick). */
  onPreview?: (value: number) => void;
};

/** A press on the stars that may become a horizontal drag. */
type Press = {
  id: number;
  x: number;
  y: number;
  /** Claimed as a drag: horizontal travel past `gesture.claimPx`. */
  dragging: boolean;
};

/** The value under the pointer, along the row of stars it was pressed on. */
function valueAt(event: PointerEvent<HTMLElement>): number | null {
  const box = event.currentTarget.getBoundingClientRect();
  return box.width > 0
    ? ratingAtFraction((event.clientX - box.left) / box.width)
    : null;
}

/**
 * The behaviour of the rating input, kept apart from its markup so the
 * shadcn migration (D20) swaps only the JSX.
 *
 * The control is ten native radios (one per half step) sharing one `name`,
 * which is what gives VoiceOver "3.5 stars, Good+, radio button, 7 of 10"
 * and Tab-into-the-checked-one for free. On top of that:
 *
 * - **Keys** go through `ratingForKey`, so arrows clamp instead of wrapping
 *   and Home/End/PageUp/PageDown work; focus follows the new value.
 * - **Taps** land on a whole star (a 44 pt target) and go through `tapStar`.
 *   The value is committed on `click` only — never on pointer-leave or hover,
 *   so a thumb scrolling the page past the stars sets nothing.
 * - **Drags** sweep the value: a press that travels sideways past
 *   `gesture.claimPx` (and more sideways than down) is claimed, the stars
 *   fill to the finger half a star at a time (`ratingAtFraction`), each new
 *   value ticks (`onPreview`), and letting go commits it. The row is
 *   `touch-action: pan-y`, so a vertical swipe is still the browser's
 *   scroll — it cancels the press and nothing changes. The click a drag
 *   ends in is swallowed, or it would apply `tapStar` on top.
 * - A click that *is* a radio's own (VoiceOver's double-tap, Space) bubbles
 *   to the star as well; the star ignores it, or it would be applied twice.
 *   A click on the star's `HapticOverlay` is a real tap and counts.
 * - A key with Alt, Ctrl or Meta held is the browser's or the OS's
 *   (Alt+Left is Back), never the rating's.
 * - **Clear** unmounts its own button, so focus moves to the first radio
 *   rather than falling to `<body>` and sending a keyboard user to the top.
 */
export function useStarRatingInput({
  value,
  onChange,
  onClear,
  disabled = false,
  onPreview,
}: UseStarRatingInputOptions) {
  const name = useId();
  const committed = normalizeRating(value);
  const radios = useRef(new Map<number, HTMLInputElement>());
  const press = useRef<Press | null>(null);
  /** Set when a drag commits, so the click it ends in is not a tap. */
  const swallowClick = useRef(false);
  const [preview, setPreviewState] = useState<number | null>(null);
  const previewRef = useRef<number | null>(null);
  const setPreview = useCallback((next: number | null) => {
    previewRef.current = next;
    setPreviewState(next);
  }, []);
  const current = preview ?? committed;

  const focusValue = useCallback((v: number) => {
    radios.current.get(v)?.focus({ preventScroll: true });
  }, []);

  const commit = useCallback(
    (next: number) => {
      if (disabled) return;
      if (next !== committed) onChange(next);
    },
    [committed, disabled, onChange],
  );

  const onPointerDown = useCallback(
    (event: PointerEvent<HTMLElement>) => {
      swallowClick.current = false;
      if (disabled || !event.isPrimary || event.button !== 0) return;
      press.current = {
        id: event.pointerId,
        x: event.clientX,
        y: event.clientY,
        dragging: false,
      };
    },
    [disabled],
  );

  const onPointerMove = useCallback(
    (event: PointerEvent<HTMLElement>) => {
      const p = press.current;
      if (p === null || p.id !== event.pointerId) return;
      if (!p.dragging) {
        const dx = Math.abs(event.clientX - p.x);
        const dy = Math.abs(event.clientY - p.y);
        if (dx < gesture.claimPx || dx <= dy) {
          // Mostly down: a scroll (or a wobble) — leave it to the page.
          if (dy >= gesture.slopPx && dy > dx) press.current = null;
          return;
        }
        p.dragging = true;
        event.currentTarget.setPointerCapture?.(event.pointerId);
      }
      const next = valueAt(event);
      if (next === null || next === previewRef.current) return;
      setPreview(next);
      onPreview?.(next);
    },
    [onPreview, setPreview],
  );

  const endPress = useCallback(
    (event: PointerEvent<HTMLElement>, keep: boolean) => {
      const p = press.current;
      if (p === null || p.id !== event.pointerId) return;
      press.current = null;
      if (!p.dragging) return;
      const next = keep ? (valueAt(event) ?? previewRef.current) : null;
      setPreview(null);
      if (next !== null) {
        swallowClick.current = true;
        commit(next);
      }
    },
    [commit, setPreview],
  );

  const onPointerUp = useCallback(
    (event: PointerEvent<HTMLElement>) => endPress(event, true),
    [endPress],
  );
  const onPointerCancel = useCallback(
    (event: PointerEvent<HTMLElement>) => endPress(event, false),
    [endPress],
  );

  const radioRef = useCallback(
    (v: number) => (el: HTMLInputElement | null) => {
      if (el === null) radios.current.delete(v);
      else radios.current.set(v, el);
    },
    [],
  );

  const onKeyDown = useCallback(
    (event: KeyboardEvent<HTMLElement>) => {
      if (disabled) return;
      if (event.altKey || event.ctrlKey || event.metaKey) return;
      const next = ratingForKey(event.key, current);
      if (next === undefined) return;
      event.preventDefault();
      commit(next);
      focusValue(next);
    },
    [commit, current, disabled, focusValue],
  );

  const onStarClick = useCallback(
    (star: number) => (event: MouseEvent<HTMLElement>) => {
      if (disabled) return;
      if (swallowClick.current) {
        swallowClick.current = false;
        return;
      }
      // A radio's own click (VoiceOver, Space) is not a tap on the star; the
      // haptic overlay's checkbox is, so only the radios are skipped.
      const target = event.target as Element | null;
      const overlay =
        (target as HTMLElement | null)?.dataset?.slot === "haptic-overlay";
      if (target?.tagName === "INPUT" && !overlay) return;
      const next = tapStar(star, committed);
      commit(next);
      focusValue(next);
    },
    [commit, committed, disabled, focusValue],
  );

  const onRadioChange = useCallback(
    (event: ChangeEvent<HTMLInputElement>) => {
      const next = normalizeRating(Number(event.currentTarget.value));
      if (next !== null) commit(next);
    },
    [commit],
  );

  const clear = useCallback(() => {
    if (disabled || onClear === undefined) return;
    onClear();
    focusValue(RATING_MIN);
  }, [disabled, focusValue, onClear]);

  return {
    name,
    current,
    radioRef,
    onKeyDown,
    onPointerDown,
    onPointerMove,
    onPointerUp,
    onPointerCancel,
    dragging: preview !== null,
    onStarClick,
    onRadioChange,
    clear,
  };
}
