"use client";

import type { ReactElement } from "react";
import { Check } from "@/components/app/icons";
import { BANDS, type Band, BandMarker } from "@/components/app/parts/Rank";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import { bandCount } from "@/components/app/parts/BandSheet";
import { feedback } from "@/lib/feedback";
import { cn } from "@/lib/utils";

export type BandPopoverProps = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** The rank row: the control the popover belongs to. */
  trigger: ReactElement;
  /** The item, for each row's name: "Outstanding, 5 beers, Stout is here". */
  subject: string;
  listName: string;
  /** The entry's band; null for an unrated entry (no radio is filled). */
  band: Band | null;
  counts: Partial<Record<Band, number>>;
  /** The list's kind, as `BandSheet` takes it (V3-26). */
  listType: string;
  onChoose: (band: Band) => void;
  onExactPosition?: () => void;
  onRemove: () => void;
};

const ROW =
  "flex min-h-11 w-full items-center gap-3 rounded-md px-2 text-left outline-none hover:bg-raised focus-visible:bg-raised focus-visible:ring-2 focus-visible:ring-ring";

/**
 * DSA-95, Cellars-desktop `item-band`: Your rank's band as a popover under
 * the rank row (the phone keeps `app/parts/BandSheet`). The list's name as a
 * caption, the five bands with their counts and a radio, then "Exact
 * position…" and "Remove from list" in danger text. Picking a band closes
 * it; Esc closes it and focus goes back to the row (Radix). It opens with
 * focus on the checked band (W-b-14), else the first. Removal is
 * undone from its toast, so it asks nothing first (KIT: Undo, not confirm).
 */
export function BandPopover({
  open,
  onOpenChange,
  trigger,
  subject,
  listName,
  band,
  counts,
  listType,
  onChoose,
  onExactPosition,
  onRemove,
}: BandPopoverProps) {
  const close = () => onOpenChange(false);
  return (
    <Popover open={open} onOpenChange={onOpenChange}>
      <PopoverTrigger asChild>{trigger}</PopoverTrigger>
      <PopoverContent
        data-slot="band-popover"
        aria-label={`Band on ${listName}`}
        side="bottom"
        align="start"
        sideOffset={8}
        className="flex w-[280px] flex-col p-2"
        onOpenAutoFocus={(event) => {
          // F-83: Radix would focus the first band; the checked one is
          // where the entry is, so focus starts there.
          const content = event.currentTarget;
          if (!(content instanceof HTMLElement)) return;
          const checked = content.querySelector<HTMLElement>(
            '[role="radio"][aria-checked="true"]',
          );
          if (checked === null) return;
          event.preventDefault();
          checked.focus();
        }}
      >
        <p className="t-cap px-2 pt-1 pb-1.5 text-ink-2">{listName}</p>
        <div role="radiogroup" aria-label="Band" className="flex flex-col">
          {BANDS.map(({ band: b, name }) => {
            const current = b === band;
            const n = counts[b] ?? 0;
            return (
              // biome-ignore lint/a11y/useSemanticElements: a popover row that closes on pick, not a form radio.
              <button
                key={b}
                type="button"
                role="radio"
                aria-checked={current}
                aria-label={`${name}, ${bandCount(n, listType)}${current ? `, ${subject} is here` : ""}`}
                onClick={() => {
                  feedback("tick");
                  close();
                  if (!current) onChoose(b);
                }}
                className={ROW}
              >
                <BandMarker band={b} />
                <span className="t-body min-w-0 flex-1 truncate text-ink">
                  {name}
                </span>
                <span className="t-cap tabular text-ink-2">{n}</span>
                <span
                  aria-hidden
                  data-slot="band-radio"
                  className={cn(
                    "ml-2 flex size-[22px] shrink-0 items-center justify-center rounded-full",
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
        <div className="-mx-2 mt-1.5 flex flex-col border-rule border-t px-2 pt-1.5">
          {onExactPosition !== undefined && (
            <button
              type="button"
              className={cn(ROW, "t-body text-ink")}
              onClick={() => {
                feedback("press");
                close();
                onExactPosition();
              }}
            >
              Exact position…
            </button>
          )}
          <button
            type="button"
            data-slot="band-popover-remove"
            className={cn(ROW, "t-body text-destructive")}
            onClick={() => {
              feedback("press");
              close();
              onRemove();
            }}
          >
            Remove from list
          </button>
        </div>
      </PopoverContent>
    </Popover>
  );
}
