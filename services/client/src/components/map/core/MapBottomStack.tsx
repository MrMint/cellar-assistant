"use client";

import type { ReactNode } from "react";
import { cn } from "@/lib/utils";

/**
 * Far below the search/filter panel (1000+); the cards inside no longer need
 * z-indexes of their own to decide which one shows. The map's overlays all
 * live inside `MapLibreRenderer`'s isolated stacking context, so these
 * numbers only order the map's own layers.
 */
export const MAP_BOTTOM_STACK_Z_INDEX = 12;

/**
 * Above the map's bottom edge (and so above the tab bar, which the map no
 * longer runs under), clear of the attribution. Inline, not a class: the
 * offset is the contract `n22-markup.test.tsx` reads.
 */
export const MAP_BOTTOM_STACK_BOTTOM = 40;

/**
 * The map's bottom cards — the error card, "Not on the map yet", the
 * location pre-prompt — in one column above the attribution. Each used to be
 * absolutely placed at the same `bottom: 40`, so when two showed at once the
 * error card sat on top of the pre-prompt and hid its Continue and Not now
 * (UX lane, 2026-10-08). Stacked, the error reads above the card it would
 * have covered. Only the cards take pointer events, never the gap between.
 */
const FOOT = {
  // The controls take 72 at the right (16, 44 and a 12 gap). The cards are
  // centred on the map and give way to the left where that would meet them.
  map: "left-[min(50%,calc(100%-72px-var(--card)/2))] [--card:min(420px,calc(100%-88px))]",
  // F-247: centred on the map the 440 pane leaves. Where that is narrower
  // than a card, the location card waits until the pane is closed, and an
  // error lies over the pane's foot: the locate button can still be pressed,
  // by its key too, and has to answer (R-555).
  pane: "left-[min(calc(50%+220px),calc(100%-72px-var(--card)/2))] [--card:min(420px,calc(100%-528px))] max-[1250px]:z-[15] max-[1250px]:[--card:min(420px,calc(100%-88px))]",
} as const;

export function MapBottomStack({
  children,
  error,
  paneOpen = false,
}: {
  /** The cards that wait where the open pane leaves no room for one. */
  children?: ReactNode;
  /** The error card, above them and never hidden. */
  error?: ReactNode;
  /**
   * The desktop place pane (440, `w-110`) covers the map's left, as the town
   * chips start past it.
   */
  paneOpen?: boolean;
}) {
  return (
    <div
      data-slot="map-bottom-stack"
      // R-532: a toast sits above the cards.
      data-bottom-bar=""
      style={{ bottom: MAP_BOTTOM_STACK_BOTTOM }}
      className={cn(
        "pointer-events-none absolute z-[12] flex w-(--card) -translate-x-1/2 flex-col gap-2 *:pointer-events-auto",
        FOOT[paneOpen ? "pane" : "map"],
      )}
    >
      {error}
      <div
        className={cn(
          "flex flex-col gap-2 empty:hidden",
          paneOpen && "max-[1250px]:hidden",
        )}
      >
        {children}
      </div>
    </div>
  );
}
