"use client";

import {
  type Dispatch,
  type RefObject,
  type SetStateAction,
  useCallback,
  useLayoutEffect,
  useMemo,
  useRef,
} from "react";
import {
  bottlesIn,
  markOf,
  type Pick,
  type PickMarks,
  type PickTile,
} from "./picks";

export type Picks = {
  selecting: boolean;
  /** Every ticked bottle, on show or not, in the order they were ticked. */
  picked: readonly Pick[];
  /** How many of them are on show. */
  here: number;
  /** Every bottle on show is ticked. */
  all: boolean;
  /** The boxes of what is on show, by tile; null while not selecting. */
  marks: PickMarks | null;
  /** Starts selecting with nothing ticked. */
  start: () => void;
  /** Ticks or unticks a tile's bottles; `range`: the run from the last one. */
  pick: (key: string, range: boolean) => void;
  /** Adds these to what is ticked; without them, everything on show. */
  pickAll: (bottles?: readonly Pick[]) => void;
  /** Unticks these: they have been moved, finished or put on a list. */
  untick: (ids: Iterable<string>) => void;
  /** Drops every tick and goes on selecting. */
  drop: () => void;
  /** Stops selecting. */
  stop: () => void;
  /** The Select button, which takes focus back when selecting ends. */
  selectRef: RefObject<HTMLButtonElement | null>;
};

/**
 * DSA-81, Select-phone: the ticked bottles. Ticks belong to bottles, not to
 * tiles: a search, a filter, another order or the page read again changes
 * none of them, and only a bottle that is gone from the list loses its own.
 */
export function usePicks({
  picking,
  setPicking,
  order,
  known,
  gone,
  canPick,
  onPick,
}: {
  /** The ticked bottles by id; null while not selecting. */
  picking: ReadonlyMap<string, Pick> | null;
  setPicking: Dispatch<SetStateAction<ReadonlyMap<string, Pick> | null>>;
  /** Tiles in screen order: what a range and Select all walk. */
  order: readonly PickTile[];
  /** The bottles the page has, shown or not, as they are now. */
  known: ReadonlyMap<string, Pick>;
  /** Whether a bottle the page doesn't have is gone, not only out of sight. */
  gone: (pick: Pick) => boolean;
  canPick: boolean;
  /** A tick was made: the pane closes. */
  onPick: () => void;
}): Picks {
  const pickAnchor = useRef<string | null>(null);
  const latest = useRef({ order, canPick, onPick });
  latest.current = { order, canPick, onPick };

  // One `pick` for good, so a tick draws only the tiles it changes.
  const pick = useCallback(
    (key: string, range: boolean) => {
      const now = latest.current;
      if (!now.canPick) return;
      const anchor = pickAnchor.current;
      const to = now.order.findIndex((tile) => tile.key === key);
      const tile = now.order[to];
      if (tile === undefined) return;
      const from =
        anchor === null ? -1 : now.order.findIndex((t) => t.key === anchor);
      setPicking((current) => {
        const next = new Map(current ?? []);
        if (range && from !== -1) {
          const run = now.order.slice(
            Math.min(from, to),
            Math.max(from, to) + 1,
          );
          for (const b of bottlesIn(run)) next.set(b.id, b);
          return next;
        }
        const on = markOf(tile, next) === true;
        for (const b of tile.bottles) {
          if (on) next.delete(b.id);
          else next.set(b.id, b);
        }
        return next;
      });
      pickAnchor.current = key;
      now.onPick();
    },
    [setPicking],
  );
  const pickAll = useCallback(
    (bottles?: readonly Pick[]) => {
      const now = latest.current;
      if (!now.canPick) return;
      now.onPick();
      const more = bottles ?? bottlesIn(now.order);
      setPicking((current) => {
        const next = new Map(current ?? []);
        for (const b of more) next.set(b.id, b);
        return next;
      });
    },
    [setPicking],
  );
  const stop = useCallback(() => {
    setPicking(null);
    pickAnchor.current = null;
  }, [setPicking]);
  const drop = useCallback(() => {
    setPicking(new Map());
    pickAnchor.current = null;
  }, [setPicking]);
  const start = useCallback(() => {
    latest.current.onPick();
    setPicking(new Map());
  }, [setPicking]);
  // Selecting ends with the last tick a write takes, never with a tap.
  const untick = useCallback(
    (ids: Iterable<string>) => {
      setPicking((current) => {
        if (current === null) return null;
        const next = new Map(current);
        for (const id of Array.from(ids)) next.delete(id);
        return next.size === 0 ? null : next;
      });
    },
    [setPicking],
  );

  // F-262 (FR-24): leaving select mode unmounts the bar. If focus was in it
  // (Esc, ✕, a write), it lands on Select, the button that put the bar there,
  // never on <body>. In the commit, not a frame.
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
    () =>
      picking === null
        ? []
        : Array.from(picking.values()).flatMap((p) => {
            const now = known.get(p.id);
            if (now !== undefined) return [now];
            return gone(p) ? [] : [p];
          }),
    [picking, known, gone],
  );
  const { marks, here, all } = useMemo(() => {
    if (picking === null) return { marks: null, here: 0, all: false };
    const ids = new Map(picked.map((p) => [p.id, p]));
    const drawn = new Map(order.map((tile) => [tile.key, markOf(tile, ids)]));
    return {
      marks: drawn,
      here: bottlesIn(order).filter((b) => ids.has(b.id)).length,
      all: order.length > 0 && order.every((t) => drawn.get(t.key) === true),
    };
  }, [picking, picked, order]);

  return {
    selecting: picking !== null,
    picked,
    here,
    all,
    marks,
    start,
    pick,
    pickAll,
    untick,
    drop,
    stop,
    selectRef,
  };
}
