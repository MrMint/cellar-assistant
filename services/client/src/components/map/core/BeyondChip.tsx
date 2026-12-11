"use client";

import { ArrowUp, Expand, ICON_STROKE } from "@/components/app/icons";
import { feedback } from "@/lib/feedback";
import { cn } from "@/lib/utils";
import type { OwnPoint, TownChip } from "./own-places";

/**
 * H5-156 / F-144 (Map board `places`): one row, one mechanism. Where your
 * places beyond this view are, by town, nearest first. A town you can see
 * part of says how many more it holds and its chip fits them all; any other
 * town's arrow points its way and the chip moves the map there. Scrolls
 * sideways; nothing when no place of yours lies beyond the view.
 */
export function TownChips({
  chips,
  onShow,
  className,
}: {
  chips: readonly TownChip[];
  onShow: (points: readonly OwnPoint[]) => void;
  className?: string;
}) {
  if (chips.length === 0) return null;
  return (
    <fieldset
      data-slot="map-towns"
      aria-label="Places beyond this view"
      className={cn(
        "m-0 -mx-4 flex h-11 min-w-0 gap-2 overflow-x-auto overflow-y-hidden overscroll-x-contain border-0 p-0 px-2 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden",
        className,
      )}
    >
      {chips.map((chip) => (
        <button
          key={chip.town}
          type="button"
          data-slot="map-town"
          data-fit={chip.fit || undefined}
          aria-label={chip.aria}
          onClick={() => {
            feedback("tick");
            onShow(chip.points);
          }}
          className="flex h-11 flex-none items-center gap-1.5 rounded-md border border-edge bg-surface-1/90 pr-3 pl-2.5 text-ink shadow-md outline-none backdrop-blur active:bg-surface-1 focus-visible:outline-2 focus-visible:outline-solid focus-visible:outline-act-ink focus-visible:-outline-offset-2"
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
          <span className="t-cap">{chip.town}</span>
          <span className="t-cap tabular text-ink-2">{chip.label}</span>
        </button>
      ))}
    </fieldset>
  );
}
