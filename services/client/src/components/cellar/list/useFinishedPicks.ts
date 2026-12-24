"use client";

import { useEffect, useRef, useState } from "react";
import { notify } from "@/components/app/notify";
import type { DiaryTiles } from "./pick-context";
import { bottlesIn, type Pick, type PickTile } from "./picks";
import type { Picks } from "./usePicks";
import type { PutBack } from "./usePutBack";

/** What a Select all read: ids the diary has under one search, not all drawn. */
type Read = { of: string; ids: ReadonlySet<string> };

export type FinishedPicks = {
  /** Finished bottles on show, drawn yet or not. */
  total: number;
  /** How many of them are ticked. */
  here: number;
  /** Their ids where they are only some of the finished; null: all of them. */
  ids: ReadonlySet<string> | null;
  /** Select all is reading the rest of them. */
  reading: boolean;
  pickAll: () => void;
};

/**
 * Finished is drawn a page at a time, so what Select says of it is counted
 * from its total, and Select all reads the rest first.
 */
export function useFinishedPicks({
  view,
  diary,
  tiles,
  picks,
  putBack,
  only,
  rest,
  narrowed,
}: {
  /** The status, search and kinds: another one is another list. */
  view: string;
  diary: DiaryTiles | null;
  /** The rows on show. */
  tiles: readonly PickTile[];
  picks: Picks;
  putBack: PutBack;
  /** What an act left undone, when only that is shown … */
  only: ReadonlySet<string> | null;
  /** … and the bottles of that act. */
  rest: readonly Pick[];
  /** A search or a filter hides some of the finished. */
  narrowed: boolean;
}): FinishedPicks {
  const [read, setRead] = useState<Read | null>(null);
  const [reading, setReading] = useState(false);
  const turn = useRef(0);
  const { selecting } = picks;

  // Selecting over, or another list: what is being read is for nobody.
  // biome-ignore lint/correctness/useExhaustiveDependencies: on each change
  useEffect(() => {
    if (selecting)
      return () => {
        turn.current += 1;
        setReading(false);
      };
  }, [view, selecting]);

  const drawn = bottlesIn(tiles);
  const ids =
    only ??
    (narrowed
      ? new Set([
          ...drawn.map((b) => b.id),
          ...(read?.of === view
            ? Array.from(read.ids).filter((id) => !putBack.ids.includes(id))
            : []),
        ])
      : null);
  const finished = picks.picked.filter((p) => p.finished);
  const here =
    ids === null
      ? finished.length
      : finished.filter((p) => ids.has(p.id)).length;
  // Put back, but in the total as it was last read.
  const back = putBack.ids.filter(
    (id) => putBack.counted(id) && (!narrowed || isOf(diary, read, view, id)),
  ).length;
  const total =
    only === null ? Math.max(0, (diary?.total ?? 0) - back) : only.size;

  const { pickAll: tick, start } = picks;
  const readAll = diary?.readAll;
  const pickAll = () => {
    if (only !== null) {
      tick(rest.filter((p) => only.has(p.id)));
      return;
    }
    if (readAll === undefined || drawn.length >= total) {
      tick();
      return;
    }
    // Selecting from here on, so that ending it ends this too.
    if (!selecting) start();
    setReading(true);
    const of = turn.current;
    readAll()
      .then(
        (all) => {
          if (turn.current !== of) return;
          const found = bottlesIn(all);
          setRead({ of: view, ids: new Set(found.map((b) => b.id)) });
          tick(found);
        },
        () => {
          if (turn.current === of)
            notify("Couldn't select them all", { tone: "error" });
        },
      )
      .finally(() => {
        if (turn.current === of) setReading(false);
      });
  };

  return { total, here, ids, reading, pickAll };
}

/** Whether a bottle was on this list as the diary was last read. */
const isOf = (
  diary: DiaryTiles | null,
  read: Read | null,
  view: string,
  id: string,
): boolean =>
  (read?.of === view && read.ids.has(id)) ||
  (diary?.tiles ?? []).some((t) => t.bottles.some((b) => b.id === id));
