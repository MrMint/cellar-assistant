"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { DiaryTiles } from "./pick-context";
import { bottlesIn, type Pick, type PickTile } from "./picks";

type Held = {
  /** The finish it was put back from: finished again is another. */
  emptyAt: string | null;
  /** The page the diary had when the act was sent: its total counts this one. */
  page: unknown;
};

const NONE: ReadonlyMap<string, Held> = new Map();

export type PutBack = {
  /** The page the diary has now: noted as a write is sent, for `add`. */
  page: () => unknown;
  /**
   * The write is through: these leave the diary before it is read again.
   * `page`: the one it had when the write was sent, whatever came since.
   */
  add: (picks: readonly Pick[], page: unknown) => void;
  /** Its Undo is through: these are finished as they were. */
  drop: (picks: readonly Pick[]) => void;
  hides: (tile: PickTile) => boolean;
  /** Whether the diary's total counts it all the same. */
  counted: (id: string) => boolean;
  ids: readonly string[];
};

/**
 * The bottles this screen has put back that the diary, as last read, still
 * has. Each is let go once a page read since is without it, so none is taken
 * off twice, and one finished again is on show.
 */
export function usePutBack(diary: DiaryTiles | null): PutBack {
  const [held, setHeld] = useState(NONE);
  const page = useRef<unknown>(null);
  if (diary !== null) page.current = diary.page;

  /** The rows it has: each bottle, and when it was finished. */
  const there = useMemo(
    () =>
      new Map(
        bottlesIn(diary?.tiles ?? []).map((b) => [b.id, b.emptyAt ?? null]),
      ),
    [diary],
  );
  useEffect(() => {
    if (diary === null) return;
    setHeld((now) => {
      const kept = Array.from(now).filter(
        ([id, { emptyAt, page: of }]) =>
          of === diary.page || there.get(id) === emptyAt,
      );
      return kept.length === now.size ? now : new Map(kept);
    });
  }, [diary, there]);

  const pageNow = useCallback(() => page.current, []);
  const add = useCallback(
    (picks: readonly Pick[], of: unknown) =>
      setHeld((now) => {
        const next = new Map(now);
        for (const { id, emptyAt = null } of picks)
          next.set(id, { emptyAt, page: of });
        return next;
      }),
    [],
  );
  const drop = useCallback(
    (picks: readonly Pick[]) =>
      setHeld((now) => {
        const next = new Map(now);
        for (const { id } of picks) next.delete(id);
        return next;
      }),
    [],
  );
  const hides = useCallback(
    (tile: PickTile) =>
      tile.bottles.some(({ id, emptyAt = null }) => {
        const one = held.get(id);
        return one !== undefined && one.emptyAt === emptyAt;
      }),
    [held],
  );
  // A row it has says so itself. One that isn't there is off the total too,
  // unless it was never loaded: then only an older page still counts it.
  const counted = (id: string): boolean => {
    const one = held.get(id);
    if (one === undefined || diary === null) return false;
    if (there.has(id)) return there.get(id) === one.emptyAt;
    const whole =
      diary.readAll === undefined || diary.tiles.length >= diary.total;
    return !whole && one.page === diary.page;
  };
  return {
    page: pageNow,
    add,
    drop,
    hides,
    counted,
    ids: Array.from(held.keys()),
  };
}
