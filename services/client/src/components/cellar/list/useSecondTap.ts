"use client";

import { useEffect, useLayoutEffect, useRef } from "react";
import { DOUBLE_TAP_MS } from "@/components/app/double-tap";
import { gesture } from "@/lib/motion";

type Tap = { readonly x: number; readonly y: number; readonly at: number };

/** Two taps this close are one place. */
const SAME_PLACE_PX = 4 * gesture.slopPx;

/**
 * The second tap of a double tap does nothing once Select's bar has changed
 * under it (R-414): the bar gives way to the tab bar as soon as the bottles
 * went, and "Select all" to the actions. It goes for every button of the bar,
 * the head and their sheets alike, however long the server took: a press in
 * the same place is dropped while it can only be the double's second half, or
 * was on its way as the bar changed. Any later one is meant for what stands
 * there now (R-562). A tap on the list itself (a box) is no such button.
 */
export function useSecondTap(bar: string): void {
  const last = useRef<Tap | null>(null);
  const changed = useRef(Number.NEGATIVE_INFINITY);
  const was = useRef(bar);
  useLayoutEffect(() => {
    if (was.current === bar) return;
    was.current = bar;
    changed.current = performance.now();
  }, [bar]);
  useEffect(() => {
    // One answer for the whole of a press: its click may come later.
    let dropped = false;
    const isSecond = ({ clientX, clientY }: MouseEvent): boolean => {
      const before = last.current;
      if (before === null || changed.current < before.at) return false;
      const now = performance.now();
      return (
        Math.hypot(clientX - before.x, clientY - before.y) <= SAME_PLACE_PX &&
        (now - before.at < DOUBLE_TAP_MS ||
          now - changed.current < gesture.liftMs)
      );
    };
    const drop = (event: MouseEvent) => {
      event.preventDefault();
      event.stopImmediatePropagation();
    };
    const press = (event: MouseEvent) => {
      if (event.type === "pointerdown") dropped = isSecond(event);
      if (dropped) drop(event);
    };
    const click = (event: MouseEvent) => {
      // A key, or a script: it names its control, wherever that stands.
      if (event.detail === 0) {
        last.current = null;
        return;
      }
      const second = dropped || isSecond(event);
      dropped = false;
      if (second) {
        drop(event);
        return;
      }
      const onList =
        event.target instanceof Element &&
        event.target.closest('[data-slot="cellar-list-page"]') !== null;
      last.current = onList
        ? null
        : { x: event.clientX, y: event.clientY, at: performance.now() };
    };
    window.addEventListener("pointerdown", press, true);
    window.addEventListener("mousedown", press, true);
    window.addEventListener("click", click, true);
    return () => {
      window.removeEventListener("pointerdown", press, true);
      window.removeEventListener("mousedown", press, true);
      window.removeEventListener("click", click, true);
    };
  }, []);
}
