"use client";

import { ArrowUp, Expand, ICON_STROKE } from "@/components/app/icons";
import { feedback } from "@/lib/feedback";
import { cn } from "@/lib/utils";
import type { OwnPoint, TownChip } from "../core/own-places";

/**
 * F-182 (FR-16, Map-desktop `places` and every list step): the row of town
 * chips along the map's top edge, where the board draws it (`.m-towns`,
 * 12 in from the map's edges). It replaced the edge arrows: their job, how
 * many of yours lie past the frame, is the chips' counts now. A town you can
 * see part of says how many more it holds and its chip fits them all; any
 * other town's arrow points its way and the chip moves the map there.
 *
 * The chips are the phone's model (`townChips` in `core/own-places`, the one
 * chip model both sizes share); this is the desktop's drawing of them. Each
 * chip is a button outlined in edge-2 (3:1, H-17) with a 2 px paper rim
 * outside it so the outline holds over any paint (A74). Nothing when no
 * place of yours lies beyond the view.
 *
 * F-247: while the place pane is open it covers the map's first 440, so the
 * row starts 12 past it, in the part of the map still in sight.
 *
 * One row, like the phone's (`TownChips`, mapperf P5): wrapped, the row
 * ran to six lines over the map at 1440 × 900. It scrolls sideways under
 * the filter row's edge fade (`PlaceFilters`), so a chip past the map's
 * right edge shows as fading out rather than cut (F-272), and a chip
 * reached by Tab scrolls into view. The gaps between chips, and the fade's
 * own run-out, pass drags through to the map.
 */
export function EdgeCounts({
  towns,
  onShowPoints,
  paneOpen = false,
}: {
  towns: readonly TownChip[];
  onShowPoints: (points: readonly OwnPoint[]) => void;
  /** The place pane covers the map's left edge (F-247). */
  paneOpen?: boolean;
}) {
  if (towns.length === 0) return null;
  return (
    <fieldset
      data-slot="map-towns"
      aria-label="Places beyond this view"
      className={cn(
        "pointer-events-none absolute top-3 right-3 z-[12] m-0 flex min-w-0 gap-2 overflow-x-auto overflow-y-hidden overscroll-x-contain border-0 p-1 pr-8 [scrollbar-width:none] [mask-image:linear-gradient(to_right,#000_calc(100%-32px),transparent)] [&::-webkit-scrollbar]:hidden",
        paneOpen ? "left-113" : "left-3",
      )}
    >
      {towns.map((chip) => (
        <button
          key={chip.town}
          type="button"
          data-slot="map-town"
          data-fit={chip.fit || undefined}
          aria-label={chip.aria}
          onClick={() => {
            feedback("tick");
            onShowPoints(chip.points);
          }}
          className="pointer-events-auto flex h-11 flex-none items-center gap-1.5 rounded-md border border-edge-2 bg-surface-1/90 pr-3 pl-2.5 text-ink shadow-md outline-none ring-2 ring-background backdrop-blur active:bg-raised focus-visible:outline-2 focus-visible:outline-solid focus-visible:outline-act-ink"
        >
          {chip.fit ? (
            <Expand
              aria-hidden
              strokeWidth={ICON_STROKE}
              className="size-4 text-ink-2"
            />
          ) : (
            <ArrowUp
              aria-hidden
              strokeWidth={ICON_STROKE}
              className="size-4 text-ink-2"
              style={{ transform: `rotate(${chip.turn}deg)` }}
            />
          )}
          <span className="t-cap whitespace-nowrap">{chip.town}</span>
          <span className="t-cap tabular text-ink-2">{chip.label}</span>
        </button>
      ))}
    </fieldset>
  );
}
