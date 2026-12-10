"use client";

import { Directions, ICON_STROKE } from "@/components/app/icons";
import { notify } from "@/components/app/notify";
import { Button } from "@/components/ui/button";
import { feedback } from "@/lib/feedback";
import { cn } from "@/lib/utils";
import { useMapDesk } from "./map-desk";

/** "1 picked", "3 picked". */
export const pickedWords = (count: number): string => `${count} picked`;

/**
 * DSB-24, Map-desktop `plan-select` (Advanced 2a): the panel's foot while
 * places are picked (X or ⌘-click on a row or a pin): how many, Clear (with
 * Undo, Q-37), and Plan a route, the one solid, which opens mapb's Plan
 * panel over the picks (`planOpen`). Add to a list joins it when mapb's
 * list picker lands (H5C-mapa-3).
 */
export function PickBar({ className }: { className?: string }) {
  const desk = useMapDesk();
  if (desk.picks.length === 0) return null;
  return (
    <div
      role="toolbar"
      aria-label="Picked places"
      data-slot="map-pick-bar"
      className={cn(
        "flex shrink-0 flex-col gap-3 border-edge border-t bg-surface-1 px-4 py-3",
        className,
      )}
    >
      <div className="flex items-center justify-between gap-2">
        <span className="t-body tabular text-ink" aria-live="polite">
          {pickedWords(desk.picks.length)}
        </span>
        <Button
          variant="outline"
          onClick={() => {
            feedback("press");
            const dropped = desk.clearPicks();
            notify("Picks cleared", {
              undo: () => desk.restorePicks(dropped),
            });
          }}
        >
          Clear
        </Button>
      </div>
      <Button
        onClick={() => {
          feedback("primary");
          desk.setPlanOpen(true);
        }}
      >
        <Directions aria-hidden strokeWidth={ICON_STROKE} />
        Plan a route
      </Button>
    </div>
  );
}
