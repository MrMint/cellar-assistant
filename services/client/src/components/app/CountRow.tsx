"use client";

import { useState } from "react";
import { Input } from "@/components/ui/input";
import { feedback, HapticOverlay } from "@/lib/feedback";
import { cn } from "@/lib/utils";
import { FilterChip } from "./FilterChip";
import { IconButton } from "./IconButton";
import { Add, Decrease } from "./icons";

/** The most one add puts in. */
export const COUNT_MAX = 99;

const PICKS = [6, 12] as const;

export type CountRowProps = {
  /** Null while the field holds no usable number: the button waits for one. */
  value: number | null;
  onChange: (value: number | null) => void;
  /** "beers": what is counted. Read out only; the button under it says it. */
  noun?: string;
  min?: number;
  max?: number;
  /** What went wrong, in the line under the row ("Couldn’t save. Try again."). */
  line?: string | null;
  /** The count is being written. */
  busy?: boolean;
  className?: string;
};

/** The line under the row, only when it has something to say. */
export const countLimit = (
  value: number | null,
  min: number,
  max: number,
): string | null =>
  value === null || value < min
    ? `${min} at least`
    : value >= max
      ? `${max} at most`
      : null;

/**
 * How many (Capture-Quantity): 6, 12, then − number ＋. It only counts; the
 * one button under it writes and repeats the number. The number is a field,
 * and nothing here focuses it, so a sheet never opens on the number pad. The
 * line's space is always kept, so nothing moves while you count; only a
 * failure too long for one line takes a second.
 */
export function CountRow({
  value,
  onChange,
  noun = "bottles",
  min = 1,
  max = COUNT_MAX,
  line = null,
  busy = false,
  className,
}: CountRowProps) {
  /** What was typed while it is no usable number: blank, or 0. */
  const [typed, setTyped] = useState("");
  const count = value ?? 0;
  const atLeast = count <= min;
  const atMost = count >= max;

  const type = (text: string) => {
    const digits = text.replace(/\D/g, "");
    const next = Number(digits);
    // A digit too many does nothing.
    if (next > max) return;
    const usable = digits !== "" && next >= min;
    setTyped(usable ? "" : digits);
    onChange(usable ? next : null);
  };
  const step = (by: 1 | -1) => {
    if (by === 1 ? atMost : atLeast) return;
    feedback("tick");
    onChange(Math.min(max, Math.max(min, count + by)));
  };

  return (
    <div data-slot="count-row" className={cn("flex flex-col", className)}>
      <fieldset
        aria-label={`How many ${noun}`}
        disabled={busy}
        className="m-0 flex min-w-0 items-center justify-between gap-2 border-0 p-0"
      >
        <div className="flex items-center gap-2">
          {PICKS.filter((pick) => pick >= min && pick <= max).map((pick) => (
            <FilterChip
              key={pick}
              selected={value === pick}
              aria-label={`${pick} ${noun}`}
              onClick={() => onChange(pick)}
              className="tabular w-12 justify-center px-0"
            >
              {pick}
            </FilterChip>
          ))}
        </div>
        <div className="flex items-center gap-1.5">
          {/* aria-disabled, not disabled: at the end the focus stays here. */}
          <IconButton
            aria-label="One fewer"
            variant="secondary"
            aria-disabled={atLeast || undefined}
            onClick={() => step(-1)}
            className="relative"
          >
            <Decrease aria-hidden />
            <HapticOverlay />
          </IconButton>
          <Input
            aria-label="Type a number"
            aria-invalid={value === null || undefined}
            inputMode="numeric"
            pattern="[0-9]*"
            autoComplete="off"
            value={value === null ? typed : String(value)}
            onFocus={(event) => event.target.select()}
            onChange={(event) => type(event.target.value)}
            // H-182: as wide as two digits at any text size, and 48 at the usual.
            className="tabular h-auto min-h-11 w-[max(3rem,calc(2ch+1rem))] px-0 text-center text-[20px] leading-6 aria-invalid:border-edge-2 aria-invalid:focus-visible:border-act-ink"
          />
          <IconButton
            aria-label="One more"
            variant="secondary"
            aria-disabled={atMost || undefined}
            onClick={() => step(1)}
            className="relative"
          >
            <Add aria-hidden />
            <HapticOverlay />
          </IconButton>
        </div>
      </fieldset>
      <p
        role="status"
        data-slot="count-line"
        className={cn(
          "t-cap tabular mt-1 min-h-[1lh]",
          line ? "text-danger" : "text-right text-ink-2",
        )}
      >
        {line ?? countLimit(value, min, max)}
      </p>
    </div>
  );
}
