"use client";

import {
  type RefObject,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import type { ListBottle } from "./model";

export type Picks = {
  /** Ticked tiles' keys; null while not selecting. */
  picking: ReadonlySet<string> | null;
  /** The ticked tiles, in screen order. */
  picked: ListBottle[];
  /** Starts selecting with nothing ticked. */
  start: () => void;
  pick: (key: string, range: boolean) => void;
  pickAll: () => void;
  clear: () => void;
  /** The Select button, which takes focus back when selecting ends. */
  selectRef: RefObject<HTMLButtonElement | null>;
};

/**
 * DSA-81: Select. Ticked tiles, null while not selecting; Shift ticks a run.
 */
export function usePicks({
  order,
  canPick,
  onPick,
}: {
  /** Tiles in screen order: what a range and Select all walk. */
  order: readonly ListBottle[];
  canPick: boolean;
  /** A tick was made: the pane closes. */
  onPick: () => void;
}): Picks {
  const [picking, setPicking] = useState<ReadonlySet<string> | null>(null);
  const pickAnchor = useRef<string | null>(null);
  const pick = (key: string, range: boolean) => {
    if (!canPick) return;
    const keys = order.map((b) => b.key);
    const anchor = pickAnchor.current;
    setPicking((current) => {
      const next = new Set(current ?? []);
      const from = anchor === null ? -1 : keys.indexOf(anchor);
      const to = keys.indexOf(key);
      if (range && from !== -1 && to !== -1) {
        for (const k of keys.slice(Math.min(from, to), Math.max(from, to) + 1))
          next.add(k);
        return next;
      }
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
    pickAnchor.current = key;
    onPick();
  };
  const pickAll = () => {
    if (!canPick) return;
    onPick();
    setPicking(new Set(order.map((b) => b.key)));
  };
  const clear = () => {
    setPicking(null);
    pickAnchor.current = null;
  };
  // F-262 (FR-24): leaving select mode unmounts the bar. If focus was in it
  // (Esc, Clear, a bulk write), it lands on Select, the toolbar's button
  // that put the bar there, never on <body>. In the commit, not a frame.
  const selectRef = useRef<HTMLButtonElement | null>(null);
  const wasPicking = useRef(false);
  useLayoutEffect(() => {
    const left = wasPicking.current && picking === null;
    wasPicking.current = picking !== null;
    if (!left) return;
    const active = document.activeElement;
    if (active === null || active === document.body) {
      selectRef.current?.focus();
    }
  }, [picking]);
  const picked = useMemo(
    () => (picking === null ? [] : order.filter((b) => picking.has(b.key))),
    [picking, order],
  );
  const start = () => {
    onPick();
    setPicking(new Set());
  };
  return { picking, picked, start, pick, pickAll, clear, selectRef };
}
