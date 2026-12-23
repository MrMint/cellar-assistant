"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { DiaryTiles } from "./pick-context";
import type { Pick, PickTile } from "./picks";

type Held = {
  /** The finish it was put back from: finished again is another. */
  emptyAt: string | null;
  /** The page the diary had then: its total still counts this bottle. */
  page: unknown;
};

const NONE: ReadonlyMap<string, Held> = new Map();

export type PutBack = {
  /** The write is through: these leave the diary before it is read again. */
  add: (picks: readonly Pick[]) => void;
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

  useEffect(() => {
    if (diary === null) return;
    const there = new Map(
      diary.tiles.flatMap((t) => t.bottles.map((b) => [b.id, b.emptyAt])),
    );
    setHeld((now) => {
      const kept = Array.from(now).filter(
        ([id, { emptyAt, page: of }]) =>
          of === diary.page ||
          (there.has(id) && (there.get(id) ?? null) === emptyAt),
      );
      return kept.length === now.size ? now : new Map(kept);
    });
  }, [diary]);

  const add = useCallback(
    (picks: readonly Pick[]) =>
      setHeld((now) => {
        const next = new Map(now);
        for (const { id, emptyAt = null } of picks)
          next.set(id, { emptyAt, page: page.current });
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
  return {
    add,
    drop,
    hides,
    counted: (id) => held.get(id)?.page === diary?.page,
    ids: Array.from(held.keys()),
  };
}
