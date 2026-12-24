"use client";

import { ToggleGroup as ToggleGroupPrimitive } from "radix-ui";
import type { ReactNode } from "react";
import { feedback } from "@/lib/feedback";
import { cn } from "@/lib/utils";

/** 1022 as "1,022": one locale, so the server and the browser agree. */
const COUNT = new Intl.NumberFormat("en-US");

export type SegmentedOption<V extends string> = {
  value: V;
  /** Always shown: a segment is never a bare glyph. */
  label: string;
  icon?: ReactNode;
  disabled?: boolean;
  /**
   * A count for the segment ("Finished 12"). Drawn as the boards' count
   * segment (kit-rules `meta-bar`, Cellars-Shelves strip, H5-52): the number
   * on top at 17 regular, the label under it in t-micro. Part of the
   * segment's name, label first, so it is heard as well as seen. Absent: one
   * line, the label alone.
   */
  count?: number;
  /**
   * A fuller spoken name when the drawn label is an abbreviation ("NV" is
   * heard as "NV, non-vintage"; F-234). Absent: the label (and count) name it.
   */
  ariaLabel?: string;
};

export type SegmentedControlProps<V extends string> = {
  options: readonly SegmentedOption<V>[];
  value: V;
  onValueChange: (value: V) => void;
  /** The group's accessible name ("Sort by", "Show"). */
  "aria-label": string;
  size?: "default" | "sm";
  /** The cue on a change: `tick` (default) or `detent` (Appearance, sort). */
  cue?: "tick" | "detent";
  className?: string;
};

/**
 * One choice out of a few, always visible (KIT § 2-3: 44 segments, r7, in a
 * 46 strip, r8, card, a 1 px edge-2 outline (3:1; A11Y-2); the current one
 * a sel fill with a 1 px inset ink ring and ink text (RA-16(1)), the rest
 * ink-3; a tick on change). Radix's single toggle group: the segments are
 * `role="radio"` with `aria-checked` inside a `radiogroup`, arrows move between
 * them, and — unlike a raw toggle group — the current segment cannot be
 * tapped off into "nothing selected".
 */
export function SegmentedControl<V extends string>({
  options,
  value,
  onValueChange,
  "aria-label": ariaLabel,
  size = "default",
  cue = "tick",
  className,
}: SegmentedControlProps<V>) {
  return (
    <ToggleGroupPrimitive.Root
      type="single"
      value={value}
      onValueChange={(next) => {
        if (next === "") return;
        feedback(cue);
        onValueChange(next as V);
      }}
      aria-label={ariaLabel}
      data-slot="segmented-control"
      className={cn(
        "inline-flex w-full items-stretch rounded-md border border-edge-2 bg-card",
        size === "default" ? "h-[46px]" : "h-[46px] md:h-9",
        className,
      )}
    >
      {options.map((option) => {
        const counted = option.count !== undefined && size === "default";
        return (
          <ToggleGroupPrimitive.Item
            key={option.value}
            value={option.value}
            disabled={option.disabled}
            aria-label={option.ariaLabel}
            data-slot="segment"
            data-counted={counted || undefined}
            className={cn(
              "flex min-w-0 flex-1 items-center justify-center rounded-segment px-3 max-[359px]:px-2 text-ink-3 outline-none transition-colors duration-(--ca-dur-micro) ease-standard focus-visible:outline-2 focus-visible:outline-solid focus-visible:outline-act-ink focus-visible:-outline-offset-2 disabled:opacity-40 data-[state=on]:bg-sel data-[state=on]:text-ink data-[state=on]:inset-ring data-[state=on]:inset-ring-ink [&_svg:not([class*='size-'])]:size-5 [&_svg]:shrink-0",
              // A counted segment is a column, the number over the label;
              // reversed so the DOM (and the name) reads label first.
              counted ? "flex-col-reverse gap-0" : "gap-1.5",
              // Default: 44 segments in the 46 strip. `sm` is for dense
              // desktop rows: 34 from md, and still 44 on a phone (F-32,
              // WALK-B-16: /rankings drew 34 px segments at 390).
              size === "default"
                ? "t-head h-11"
                : "t-head h-11 md:t-cap md:h-[34px] md:font-semibold",
            )}
          >
            {option.icon}
            <span className={cn("truncate", counted && "t-micro")}>
              {option.label}
            </span>
            {option.count !== undefined && (
              <>
                {/* A space for the accessible name ("Finished 12", not
                  "Finished12"); between flex items it draws nothing. */}{" "}
                <span
                  data-slot="segment-count"
                  className={cn(
                    "tabular font-normal",
                    counted && "text-[17px] leading-5",
                  )}
                >
                  {COUNT.format(option.count)}
                </span>
              </>
            )}
          </ToggleGroupPrimitive.Item>
        );
      })}
    </ToggleGroupPrimitive.Root>
  );
}
