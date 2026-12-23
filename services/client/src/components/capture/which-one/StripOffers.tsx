"use client";

import { ChevronDown } from "@/components/app/icons";
import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/ui/spinner";
import { feedback } from "@/lib/feedback";
import { cn } from "@/lib/utils";
import { addedCount, type StripEntry, secondRow } from "./strip";

export type StripOffersProps = {
  entry: StripEntry;
  onCheckIn?: (entry: StripEntry) => void;
  /** `Add`, or a new drink's `Add new`. */
  onAddNew: (entry: StripEntry) => void;
  /** `1 beer ▾`: that photo's sheet, how many. */
  onHowMany?: (entry: StripEntry) => void;
  className?: string;
};

/**
 * A photo's second row, on the strip and in its Photos row: Check in left,
 * Add right, always (Check-in-from-add). Once checked in, Check in's place
 * is empty, so a second tap in the same spot lands on nothing. Large text on a
 * small phone puts Add under it, for a word never leaves its button (H-195).
 */
export function StripOffers({
  entry,
  onCheckIn,
  onAddNew,
  onHowMany,
  className,
}: StripOffersProps) {
  const row = secondRow(entry);
  if (row === null) return null;
  const { add } = row;
  const count = row.counts ? addedCount(entry) : null;
  const pill =
    count !== null && onHowMany !== undefined && entry.batchId !== undefined;
  if (onCheckIn === undefined && add === undefined && !pill) return null;
  const named = entry.name ?? "it";
  return (
    <div
      data-slot="strip-offers"
      className={cn("flex flex-wrap gap-[8px]", className)}
    >
      {row.checkIn === "spent" ? (
        <span aria-hidden className="h-[44px] min-w-0 flex-1" />
      ) : (
        onCheckIn !== undefined && (
          <Button
            variant={row.checkIn === "solid" ? "default" : "outline"}
            className="h-[44px] min-w-fit flex-1 px-[12px]"
            aria-haspopup="dialog"
            aria-label={`Check in ${named}`}
            disabled={entry.busy}
            onClick={() => {
              feedback("press");
              onCheckIn(entry);
            }}
          >
            Check in
          </Button>
        )
      )}
      {add !== undefined && (
        <Button
          variant={add.solid ? "default" : "outline"}
          className="relative h-[44px] min-w-fit flex-1 px-[12px]"
          aria-label={`${add.word} ${named}`}
          aria-busy={entry.busy || undefined}
          onClick={() => {
            if (!entry.busy) onAddNew(entry);
          }}
        >
          {/* ADD-56: the label keeps the button's width; a 16 px spinner
              stands in for it while the add is in flight. */}
          <span className={cn(entry.busy && "invisible")}>{add.word}</span>
          {entry.busy && (
            <Spinner aria-hidden className="absolute inset-0 m-auto size-4" />
          )}
        </Button>
      )}
      {pill && (
        <Button
          variant="outline"
          className="tabular ml-auto h-[44px]"
          aria-haspopup="dialog"
          aria-label={`${count} added. Change how many`}
          disabled={entry.busy}
          onClick={() => {
            feedback("press");
            onHowMany(entry);
          }}
        >
          {count}
          <ChevronDown aria-hidden />
        </Button>
      )}
    </div>
  );
}
