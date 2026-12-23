"use client";

import { useEffect, useLayoutEffect, useRef } from "react";
import { dropSecondTap } from "@/components/tier-list/second-tap";

type Tap = Parameters<typeof dropSecondTap>[0];

/**
 * The second tap of a double tap does nothing once Select's bar has changed
 * under it (R-414): the bar gives way to the tab bar as soon as the bottles
 * went, and "Select all" to the actions. It goes for every button of the bar,
 * the head and their sheets alike, from the moment `bar` changes, however
 * long the server took. A tap on the list itself (a box) is no such button.
 */
export function useSecondTap(bar: string): void {
  const last = useRef<Tap | null>(null);
  useEffect(() => {
    const note = ({ target, detail, clientX, clientY }: MouseEvent) => {
      const onList =
        target instanceof Element &&
        target.closest('[data-slot="cellar-list-page"]') !== null;
      last.current = onList ? null : { detail, clientX, clientY };
    };
    window.addEventListener("click", note, true);
    return () => window.removeEventListener("click", note, true);
  }, []);
  const was = useRef(bar);
  useLayoutEffect(() => {
    if (was.current === bar) return;
    was.current = bar;
    if (last.current !== null) dropSecondTap(last.current);
  }, [bar]);
}
