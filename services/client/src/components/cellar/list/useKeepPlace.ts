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
      if (key !== undefined) {
        const tile = tileOf(list, tileId(key));
        if (tile !== null)
          place.current = {
            id: tile.id,
            top: tile.getBoundingClientRect().top,
          };
        return;
      }
      // At its top it stays there: the title is what was in view.
      if (scroller.scrollTop <= 0) return;
      const from = scroller.getBoundingClientRect().top + OVER_TOP;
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
