"use client";

import {
  type MouseEvent,
  type ReactNode,
  useEffect,
  useLayoutEffect,
  useRef,
} from "react";
import { DOUBLE_TAP_MS } from "@/components/app/double-tap";
import { gesture } from "@/lib/motion";

/** Two taps this close are one place. */
const SAME_PLACE_PX = 4 * gesture.slopPx;
/** A tap this soon after another was meant for what stood there then. */
const SAME_TAP_MS = 2 * gesture.holdMs;

type Tap = {
  readonly control: Element | null;
  readonly x: number;
  readonly y: number;
  readonly at: number;
};

const controlOf = (target: EventTarget | null): Element | null =>
  target instanceof Element
    ? target.closest("a, button, input, label, [role]")
    : null;

const isSamePlace = (
  { clientX, clientY }: { clientX: number; clientY: number },
  { x, y }: Tap,
): boolean => Math.hypot(clientX - x, clientY - y) <= SAME_PLACE_PX;

/**
 * R-398: one press, one drink. In a list whose rows leave or open on a tap,
 * the next row moves under the finger, and a second tap would take it too.
 * Here a tap where the last one was, on another control, does nothing until
 * the person has had time to see what is there now: a moment after the first
 * tap, and after the list last moved. A tap anywhere else, or on the same
 * control, is left alone, and so are keys.
 *
 * With a `layout`, the wait is for what moved: while it stays as it was, only
 * the second half of a double tap does nothing. A button that takes another's
 * place there (the camera is off, "Use a photo") was put there to be pressed
 * (R-561).
 *
 * Goes around the list and any sheet its rows open (React's tree, so one in a
 * portal counts).
 */
export function SteadyTaps({
  layout,
  children,
}: {
  /** Changes whenever what stands where does. */
  layout?: string;
  children: ReactNode;
}) {
  const last = useRef<Tap | null>(null);
  const moved = useRef({ layout, at: Number.NEGATIVE_INFINITY });
  useLayoutEffect(() => {
    if (moved.current.layout === layout) return;
    moved.current = { layout, at: performance.now() };
  }, [layout]);
  // R-514: nor does its press close what the first tap opened. An overlay
  // listens on the document for a press outside it, so this one stops first.
  useEffect(() => {
    const press = (event: PointerEvent) => {
      const before = last.current;
      if (
        before !== null &&
        isSamePlace(event, before) &&
        performance.now() - before.at < SAME_TAP_MS &&
        moved.current.at >= before.at &&
        controlOf(event.target) !== before.control
      ) {
        event.stopPropagation();
      }
    };
    window.addEventListener("pointerdown", press, true);
    return () => window.removeEventListener("pointerdown", press, true);
  }, []);
  const steady = (event: MouseEvent) => {
    // A key, or a script: it names its control, wherever that stands.
    if (event.detail === 0) return;
    // So does a screen reader's press that gives no place at all.
    if (event.clientX === 0 && event.clientY === 0) return;
    const at = performance.now();
    // Nothing moved since the last tap: what is here now is meant.
    const still = (tap: Tap) =>
      layout !== undefined && moved.current.at < tap.at;
    const control = controlOf(event.target);
    const before = last.current;
    if (
      before !== null &&
      control !== null &&
      control !== before.control &&
      isSamePlace(event, before) &&
      (at - before.at < (still(before) ? DOUBLE_TAP_MS : SAME_TAP_MS) ||
        at - moved.current.at < gesture.holdMs)
    ) {
      event.preventDefault();
      event.stopPropagation();
      return;
    }
    last.current = { control, x: event.clientX, y: event.clientY, at };
  };
  return (
    <div className="contents" onClickCapture={steady}>
      {children}
    </div>
  );
}
