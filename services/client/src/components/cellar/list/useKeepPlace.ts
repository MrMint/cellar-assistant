"use client";

import { type RefObject, useCallback, useLayoutEffect, useRef } from "react";
import { SCROLLER_SELECTOR } from "@/components/app/TabBar";
import { tileId } from "./ListTile";

/** What stands over the list's top while selecting, and the compact bar. */
const OVER_TOP = 56;

type Place = { id: string; top: number };

/**
 * Selecting starts and ends where the list was. What stands over the tiles
 * changes with it (the title row, Added today), so a tile is noted first and
 * the scroller brings it back to where it stood. `note` is called just before
 * `selecting` turns: with the tile that was tapped, or for the first in view.
 * A bottle picked from a copy of its tile (Added today, a shelf), which goes
 * as selecting starts, has its own tile brought to where the copy stood.
 */
export function useKeepPlace(
  root: RefObject<HTMLElement | null>,
  selecting: boolean,
): (key?: string) => void {
  const place = useRef<Place | null>(null);
  const note = useCallback(
    (key?: string) => {
      place.current = null;
      const list = root.current;
      const scroller = list?.closest(SCROLLER_SELECTOR);
      if (list == null || scroller == null) return;
      const view = scroller.getBoundingClientRect();
      const from = view.top + OVER_TOP;
      if (key !== undefined) {
        const id = tileId(key);
        const inView = (tile: HTMLElement) => {
          const { top, bottom } = tile.getBoundingClientRect();
          return bottom > from && top < view.bottom;
        };
        const tile = tileOf(list, id);
        if (tile !== null && inView(tile)) {
          place.current = { id, top: tile.getBoundingClientRect().top };
          return;
        }
        const copy = Array.from(
          list.querySelectorAll<HTMLElement>(`[data-key="${CSS.escape(key)}"]`),
        ).find(inView);
        // Whole, not half under the head or the bar.
        const top = Math.min(
          Math.max(copy?.getBoundingClientRect().top ?? from, from),
          (from + view.bottom) / 2,
        );
        place.current = { id, top };
        return;
      }
      // At its top it stays there: the title is what was in view.
      if (scroller.scrollTop <= 0) return;
      for (const tile of list.querySelectorAll(`[id^="${tileId("")}"]`)) {
        const { top, bottom } = tile.getBoundingClientRect();
        if (bottom <= from) continue;
        place.current = { id: tile.id, top };
        return;
      }
    },
    [root],
  );

  const was = useRef(selecting);
  useLayoutEffect(() => {
    if (was.current === selecting) return;
    was.current = selecting;
    const at = place.current;
    place.current = null;
    const scroller = root.current?.closest(SCROLLER_SELECTOR);
    if (at === null || scroller == null) return;
    const back = () => {
      const tile = root.current === null ? null : tileOf(root.current, at.id);
      if (tile === null) return;
      const by = tile.getBoundingClientRect().top - at.top;
      if (Math.abs(by) >= 1) scroller.scrollTop += by;
    };
    back();
    // Once more after the browser's own say (scroll anchoring).
    const frame = requestAnimationFrame(back);
    return () => cancelAnimationFrame(frame);
  }, [root, selecting]);

  return note;
}

const tileOf = (list: HTMLElement, id: string): HTMLElement | null =>
  list.querySelector<HTMLElement>(`#${CSS.escape(id)}`);
