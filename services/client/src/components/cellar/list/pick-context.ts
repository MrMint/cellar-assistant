"use client";

import { createContext, useContext, useEffect } from "react";
import type { PickMark, PickTile } from "./picks";

/** What the Finished diary has for Select: it is drawn apart from the list. */
export type DiaryTiles = {
  /** The rows drawn, in screen order. */
  tiles: readonly PickTile[];
  /** Every finished bottle it goes on to, drawn or not. */
  total: number;
  /** The server's page `total` came with: another one is another read. */
  page: unknown;
  /** Reads the rest of them, for Select all; absent when `tiles` is all. */
  readAll?: () => Promise<readonly PickTile[]>;
};

export type DiaryPicks = {
  /** A row's box; undefined while not selecting. */
  markOf: (key: string) => PickMark | undefined;
  onPick: (key: string, range: boolean) => void;
  /** Whether a row is on show: not one put back, nor one an act is done with. */
  shows: (tile: PickTile) => boolean;
  /** The diary says what it has, and that it is gone (null). */
  register: (diary: DiaryTiles | null) => void;
};

/** Set by `CellarList`; null where the diary can't be picked from. */
export const DiaryPicksContext = createContext<DiaryPicks | null>(null);

/** The diary's side: hands its rows over, and draws what comes back. */
export function useDiaryPicks(diary: DiaryTiles): DiaryPicks | null {
  const picks = useContext(DiaryPicksContext);
  const register = picks?.register;
  useEffect(() => {
    register?.(diary);
  }, [register, diary]);
  useEffect(() => () => register?.(null), [register]);
  return picks;
}
