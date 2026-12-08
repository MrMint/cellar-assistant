"use client";

import { Slider as SliderPrimitive } from "radix-ui";
import type { ApiItemType } from "@/components/cellar-api/itemTypes";
import { cn } from "@/lib/utils";
import { levelValueText } from "./pour-plan";

/**
 * The range's colour: the type's text-safe hue (BottleCard's level bar uses
 * the same, for the same 3:1 against the track). Written out so Tailwind
 * sees each class.
 */
const RANGE_FILL: Readonly<Record<ApiItemType, string>> = {
  WINE: "bg-type-wine-text",
  BEER: "bg-type-beer-text",
  SPIRIT: "bg-type-spirit-text",
  SAKE: "bg-type-sake-text",
  COFFEE: "bg-type-coffee-text",
  TEA: "bg-type-tea-text",
};

export type PourLevelProps = {
  type: ApiItemType;
  /** What was in the bottle when the sheet opened — the most it can show. */
  from: number;
  /** The level after this pour. */
  value: number;
  onChange: (level: number) => void;
};

/**
 * "Pour": the level after this pour, on a slider (Cellars-Pour Q-63). Not a
 * bottle picture: the slider reads as a number and spans the thumb's reach,
 * and the page's ten-cell gauge is the picture. Arrows move it by 1, Page by
 * 10, Home empties it, End puts it back; `data-vaul-no-drag` so a drag along
 * it does not pull the sheet.
 */
export function PourLevel({ type, from, value, onChange }: PourLevelProps) {
  return (
    <SliderPrimitive.Root
      value={[value]}
      min={0}
      max={Math.max(1, from)}
      step={1}
      disabled={from === 0}
      onValueChange={(next) => onChange(next[0] ?? value)}
      className="relative flex h-11 w-full touch-none select-none items-center"
      data-slot="pour-level"
      data-vaul-no-drag=""
    >
      <SliderPrimitive.Track className="relative h-2 grow overflow-hidden rounded-full bg-sel">
        <SliderPrimitive.Range
          className={cn("absolute h-full", RANGE_FILL[type])}
        />
      </SliderPrimitive.Track>
      <SliderPrimitive.Thumb
        aria-label="Level after this pour"
        aria-valuetext={levelValueText(from, value)}
        className="block size-7 rounded-full bg-ink shadow-sm outline-none ring-ring/50 focus-visible:ring-4"
      />
    </SliderPrimitive.Root>
  );
}
