"use client";

import { feedback } from "@/lib/feedback";
import { cn } from "@/lib/utils";
import type { AppIcon } from "../icons";

const COUNT = new Intl.NumberFormat("en-US");

/** The result line's words: "240 bottles · A–Z", or "12 of 240 bottles · A–Z". */
export function countLine(
  total: number,
  noun: string,
  order?: string,
  matching?: number,
): string {
  const head =
    matching === undefined
      ? `${COUNT.format(total)} ${noun}`
      : `${COUNT.format(matching)} of ${COUNT.format(total)} ${noun}`;
  return order === undefined ? head : `${head} · ${order}`;
}

/**
 * KIT § 2 "Count strip": a 44 strip, r8, edge, saying how many and in what
 * order ("240 bottles · A–Z"), and how many match while filtered
 * ("12 of 240 bottles · A–Z", KIT § 5). A polite live region, so a filter's
 * result is heard.
 */
export function CountStrip({
  total,
  noun,
  order,
  matching,
  className,
}: {
  total: number;
  /** Plural noun ("bottles"); the singular is the caller's at 1. */
  noun: string;
  /** The order in words ("A–Z", "Newest"). */
  order?: string;
  /** While filtered: how many match. */
  matching?: number;
  className?: string;
}) {
  return (
    <p
      role="status"
      data-slot="count-strip"
      className={cn(
        "t-cap tabular flex min-h-11 items-center rounded-md border border-edge px-3 text-ink-2",
        className,
      )}
    >
      {countLine(total, noun, order, matching)}
    </p>
  );
}

const segmentClass =
  "flex h-11 flex-1 flex-col items-center justify-center rounded-segment px-1.5 whitespace-nowrap outline-none transition-colors duration-(--ca-dur-micro) ease-standard focus-visible:outline-2 focus-visible:outline-solid focus-visible:outline-act-ink focus-visible:-outline-offset-2";
/** A selected segment: `sel` and an inset 1 px ink ring (3:1, distinct). */
const segmentOn = "bg-sel text-ink ring-1 ring-ink ring-inset";

export type CountCell<K extends string> = {
  value: K;
  /** The word under the number ("Beer", "Open"). */
  label: string;
  count: number;
  /** H-117: the kind's glyph, drawn beside the number. */
  glyph?: AppIcon;
};

/**
 * The kit board's count filters: an optional lead chip ("20 Open") and a
 * strip of kind counts in one 46 frame (44 cells). Each cell is the count
 * over its label (N-04: no glyph unless a caller passes one). With `all`,
 * the strip opens with an "All" cell that is on while nothing filters
 * (CEL-21). Each cell filters; a tap on the one that is on clears it. Cells
 * with a zero count are hidden (amendments: "kinds with none hidden"). The
 * chip and the strip are outlined controls at 3:1 (`edge-2`); a selected
 * chip is `sel` with an ink outline, a selected segment `sel` with an inset
 * ink ring. Ticks on every change.
 */
export function CountFilters<K extends string>({
  lead,
  all,
  cells,
  value,
  onValueChange,
  "aria-label": ariaLabel,
  className,
}: {
  lead?: CountCell<K>;
  /** The strip's first cell ("27 All"), on while nothing filters. */
  all?: { label: string; count: number };
  cells: readonly CountCell<K>[];
  value: K | null;
  onValueChange: (next: K | null) => void;
  "aria-label": string;
  className?: string;
}) {
  const shown = cells.filter((cell) => cell.count > 0);
  const press = (cell: CountCell<K>) => () => {
    feedback("tick");
    onValueChange(value === cell.value ? null : cell.value);
  };
  const cellBody = (cell: Omit<CountCell<K>, "value">) => (
    <>
      {/* F-136: at least 32 wide, so with the segment's padding a cell is
          never under the 44 target. */}
      <span className="flex min-w-8 items-center justify-center gap-1">
        {cell.glyph !== undefined && (
          <cell.glyph aria-hidden className="size-3.5 shrink-0 text-glyph" />
        )}
        <span className="t-head tabular text-ink">{cell.count}</span>
      </span>
      <span className="t-micro">{cell.label}</span>
    </>
  );
  return (
    // biome-ignore lint/a11y/useSemanticElements: a group of toggle buttons, not a form fieldset.
    <div
      role="group"
      aria-label={ariaLabel}
      data-slot="count-filters"
      className={cn("flex gap-2", className)}
    >
      {lead !== undefined && lead.count > 0 && (
        <button
          type="button"
          aria-pressed={value === lead.value}
          onClick={press(lead)}
          className={cn(
            "flex h-[46px] w-15 shrink-0 flex-col items-center justify-center rounded-md border outline-none transition-[background-color,transform] duration-(--ca-dur-micro) ease-standard focus-visible:outline-2 focus-visible:outline-solid focus-visible:outline-act-ink focus-visible:outline-offset-2 active:scale-97 motion-reduce:active:scale-100",
            value === lead.value
              ? "border-ink bg-sel text-ink"
              : "border-edge-2 text-ink-2",
          )}
        >
          {cellBody(lead)}
        </button>
      )}
      {shown.length > 0 && (
        // F-136: the segments keep their own width (label + 44 target);
        // more cells than the row holds scroll, never squash.
        <div className="flex h-[46px] min-w-0 flex-1 overflow-x-auto rounded-md border border-edge-2 [scrollbar-width:none]">
          {all !== undefined && (
            <button
              type="button"
              aria-pressed={value === null}
              data-slot="count-filters-all"
              onClick={() => {
                if (value === null) return;
                feedback("tick");
                onValueChange(null);
              }}
              className={cn(
                segmentClass,
                value === null ? segmentOn : "text-ink-2",
              )}
            >
              {cellBody(all)}
            </button>
          )}
          {shown.map((cell) => (
            <button
              key={cell.value}
              type="button"
              aria-pressed={value === cell.value}
              onClick={press(cell)}
              className={cn(
                segmentClass,
                value === cell.value ? segmentOn : "text-ink-2",
              )}
            >
              {cellBody(cell)}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
