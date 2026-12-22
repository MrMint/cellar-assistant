"use client";

import { Slider as SliderPrimitive } from "radix-ui";
import type { ApiItemType } from "@/components/cellar-api/itemTypes";
import { levelValueText } from "./pour-plan";

/**
 * The board's slider (Cellars-Pour `.ltrack`/`.lthumb`, FI2-26): a 12 px
 * `sel` track with an `ink-2` fill — never the type's hue — and a 24 px
 * white thumb with a hairline ring and a soft shadow.
 */
export const POUR_LEVEL_CLASSES = {
  track: "relative h-3 grow overflow-hidden rounded-full bg-sel",
  range: "absolute h-full bg-ink-2",
  thumb:
    "block size-6 rounded-full bg-on-glass shadow-[0_0_0_1px_var(--color-edge-2),0_1px_4px_var(--color-scrim-pk)] outline-none focus-visible:outline-2 focus-visible:outline-solid focus-visible:outline-act-ink focus-visible:outline-offset-2",
} as const;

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
      <SliderPrimitive.Track className={POUR_LEVEL_CLASSES.track}>
        <SliderPrimitive.Range className={POUR_LEVEL_CLASSES.range} />
      </SliderPrimitive.Track>
      <SliderPrimitive.Thumb
        aria-label="Level after this pour"
        aria-valuetext={levelValueText(type, from, value)}
        className={POUR_LEVEL_CLASSES.thumb}
      />
    </SliderPrimitive.Root>
  );
}
