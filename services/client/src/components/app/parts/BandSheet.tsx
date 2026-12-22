"use client";

import { LIST_KINDS } from "@/components/tier-list/lists/model";
import { buttonVariants } from "@/components/ui/button-variants";
import { feedback } from "@/lib/feedback";
import { cn } from "@/lib/utils";
import { BottomSheet } from "../BottomSheet";
import { Check, ChevronRight, Delete, ICON_STROKE, Ranked } from "../icons";
import { BANDS, type Band, BandMarker, bandName } from "./Rank";

export type BandSheetProps = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** What is ranked: the sheet's title. */
  subject: string;
  rank: number;
  band: Band;
  listName: string;
  /** How many sit in each band now. */
  counts: Readonly<Partial<Record<Band, number>>>;
  /**
   * The list's kind, which its counts are in: "6 beers", "6 places" (A5,
   * V3-26). "" where the caller knows only that it ranks drinks: "6 drinks".
   */
  listType: string;
  /** A band was chosen (not the current one). The caller moves and toasts. */
  onChoose: (band: Band) => void;
  /** "Exact position…": the caller opens the pairwise placement. */
  onExactPosition?: () => void;
  /** "Remove from list": the caller confirms (a list entry is the owner's). */
  onRemove?: () => void;
};

/**
 * The band sheet (CROSS-LOT: Social-Lists 23): the subject as its title,
 * "#27 · Very good · Cafe List" under it, five band rows (marker, name, count,
 * a check on the current one), then "Exact position…" and "Remove from list".
 * Choosing ticks and closes; the caller raises "Moved to Very good · #27 ·
 * <subject>" with Undo.
 */
export function BandSheet(props: BandSheetProps) {
  const { open, onOpenChange, subject, rank, band, listName } = props;
  return (
    <BottomSheet
      open={open}
      onOpenChange={onOpenChange}
      title={subject}
      description={
        <span className="t-cap tabular text-ink-2">
          #{rank} · {bandName(band)} · {listName}
        </span>
      }
    >
      <BandSheetContent {...props} />
    </BottomSheet>
  );
}

// A fixed locale, so the server and the client print the same digits.
const COUNT = new Intl.NumberFormat("en-US");

const DRINKS = { one: "drink", many: "drinks" } as const;

/** "1 beer" · "1,240 drinks": a band's count, in the list's kind (A5). */
export const bandCount = (n: number, listType: string): string => {
  const kind =
    LIST_KINDS.find(({ value }) => value === listType.toLowerCase()) ?? DRINKS;
  return `${COUNT.format(n)} ${n === 1 ? kind.one : kind.many}`;
};

/**
 * The sheet's body, apart from the sheet so its markup renders on its own.
 * Each band row is named "Very good, 4 beers" (and ", <subject> is here" on
 * the current one), as the board names it (A5).
 */
export function BandSheetContent({
  onOpenChange,
  subject,
  band,
  counts,
  listType,
  onChoose,
  onExactPosition,
  onRemove,
}: BandSheetProps) {
  const close = () => onOpenChange(false);
  const row =
    "-mx-4 flex h-[52px] w-[calc(100%+2rem)] items-center gap-3 px-4 text-left outline-none active:bg-raised focus-visible:bg-raised";
  return (
    <>
      <div
        role="radiogroup"
        aria-label="Band"
        data-slot="band-sheet"
        className="flex flex-col"
      >
        {BANDS.map(({ band: b, name }) => {
          const current = b === band;
          const n = bandCount(counts[b] ?? 0, listType);
          return (
            // biome-ignore lint/a11y/useSemanticElements: a sheet row, not a native radio: it closes the sheet on tap.
            <button
              key={b}
              type="button"
              role="radio"
              aria-checked={current}
              aria-label={`${name}, ${n}${current ? `, ${subject} is here` : ""}`}
              onClick={() => {
                feedback("tick");
                close();
                if (!current) onChoose(b);
              }}
              className={row}
            >
              <BandMarker band={b} />
              <span className="t-head min-w-0 flex-1 truncate text-ink">
                {name}
              </span>
              <span className="t-cap tabular text-ink-3">{n}</span>
              {/* FI2-19: every band draws its radio — a 1.5 px ink-3 ring,
                  filled with a check on the current one (Cellars-Pour .rad). */}
              <span
                aria-hidden
                data-slot="band-radio"
                className={cn(
                  "ml-3 flex size-[22px] shrink-0 items-center justify-center rounded-full",
                  current
                    ? "bg-act text-on-act"
                    : "shadow-[inset_0_0_0_1.5px_var(--color-ink-3)]",
                )}
              >
                <Check
                  strokeWidth={2.5}
                  className={cn("size-3", !current && "invisible")}
                />
              </span>
            </button>
          );
        })}
      </div>
      {(onExactPosition !== undefined || onRemove !== undefined) && (
        <div className="mt-1.5 flex flex-col border-rule border-t pt-1.5">
          {onExactPosition !== undefined && (
            <button
              type="button"
              className={cn(row, "text-ink")}
              onClick={() => {
                feedback("press");
                close();
                onExactPosition();
              }}
            >
              <Ranked
                aria-hidden
                strokeWidth={ICON_STROKE}
                className="size-5 text-act-ink"
              />
              <span className="t-body min-w-0 flex-1">Exact position…</span>
              <ChevronRight
                aria-hidden
                strokeWidth={ICON_STROKE}
                className="size-5 shrink-0 text-ink-3"
              />
            </button>
          )}
          {onRemove !== undefined && (
            // A4: the board's Remove is an outlined danger button, not a row.
            <button
              type="button"
              data-slot="band-sheet-remove"
              className={cn(
                buttonVariants({ variant: "destructive" }),
                "mt-2 mb-1 w-full",
              )}
              onClick={() => {
                feedback("press");
                close();
                onRemove();
              }}
            >
              <Delete
                aria-hidden
                strokeWidth={ICON_STROKE}
                className="size-5"
              />
              Remove from list
            </button>
          )}
        </div>
      )}
    </>
  );
}
