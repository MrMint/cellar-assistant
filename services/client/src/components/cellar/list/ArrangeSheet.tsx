"use client";

import { Slot } from "radix-ui";
import { useState } from "react";
import { BottomSheet } from "@/components/app/BottomSheet";
import { Arrange, Check } from "@/components/app/icons";
import { AnchoredSheet } from "@/components/app/overlays/AnchoredSheet";
import { afterHistorySettles } from "@/components/app/overlays/layers";
import { SegmentedControl } from "@/components/app/SegmentedControl";
import { Button } from "@/components/ui/button";
import { breakpointUp, useMediaQuery } from "@/hooks/useMediaQuery";
import { feedback } from "@/lib/feedback";
import { cn } from "@/lib/utils";
import { CELLAR_STATUSES, type CellarStatus } from "../cellarItemsQuery";
import { ARRANGEMENTS, type Arrangement, arrangementOf } from "./model";

export type ArrangeSheetProps = {
  arrangement: Arrangement;
  onArrangementChange: (next: Arrangement) => void;
  status: CellarStatus;
  onStatusChange: (next: CellarStatus) => void;
  /** Bottles per Show segment: In cellar, Finished, All. */
  statusCounts: Record<CellarStatus, number>;
  onJump: () => void;
  /** A search orders by match: the sorts step aside, the Show strip stays. */
  searching: boolean;
  /** Arrangements this shelf has nothing for (no location, no drink-by). */
  without?: readonly Arrangement[];
  /** Controlled open (the desktop shelf's S key); uncontrolled when absent. */
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
};

/**
 * The Arrange sheet (lot-cellars-shelves-12; combined-02): Show (In cellar,
 * Finished, All, with counts), then Group (A–Z, Maker, Style, Location,
 * Shelves) and Sort (Newest, Top rated, Unrated, Drink by, Least left), and
 * "Jump to a letter".
 * Group headers only, no hint lines (Shelves ruling 5: 25 words). A bottom
 * sheet on a phone, a 280 popover at the button from `md`.
 *
 * Each choice is a radio (CEL-25): the chosen one a filled action disc with
 * a check, the rest a 1.5 px `ink-3` ring. On a phone "Jump to a letter"
 * sits on the sheet's title line (CEL-27), so the sheet draws its own title.
 */
export function ArrangeSheet({
  arrangement,
  onArrangementChange,
  status,
  onStatusChange,
  statusCounts,
  onJump,
  searching,
  without = [],
  open: given,
  onOpenChange,
}: ArrangeSheetProps) {
  const [own, setOwn] = useState(false);
  const open = given ?? own;
  const setOpen = (next: boolean) => {
    setOwn(next);
    onOpenChange?.(next);
  };
  const desktop = useMediaQuery(breakpointUp("md"));
  const current = arrangementOf(arrangement);
  const choose = (next: Arrangement) => {
    if (next !== arrangement) feedback("detent");
    // Close first, then write `?sort=` once the sheet's history entry is
    // gone: written now, it lands on that entry and Back pops it (F-136).
    setOpen(false);
    afterHistorySettles(() => onArrangementChange(next));
  };
  const offered = ARRANGEMENTS.filter(
    (entry) => entry.value === arrangement || !without.includes(entry.value),
  );
  const row = (entry: (typeof ARRANGEMENTS)[number]) => {
    const on = entry.value === arrangement;
    return (
      <button
        key={entry.value}
        type="button"
        role="menuitemradio"
        aria-checked={on}
        aria-label={entry.label}
        onClick={() => choose(entry.value)}
        className={cn(
          "t-body flex min-h-12 w-full items-center justify-between gap-3 rounded-md px-2 text-left outline-none transition-colors duration-(--ca-dur-micro) ease-standard focus-visible:outline-2 focus-visible:outline-solid focus-visible:outline-act-ink active:bg-raised [@media(hover:hover)]:hover:bg-raised",
          on ? "text-ink" : "text-ink-2",
        )}
      >
        {entry.short}
        <RadioMark on={on} />
      </button>
    );
  };
  // FI2-23 (H5-160): Finished is a diary in finish order, so the button
  // names the view, as the board's `finished` state draws it.
  const finished = status === "finished";
  const trigger = (
    <Button
      variant="outline"
      aria-label={`Arrange: ${finished ? "Finished" : current.label}`}
      data-slot="cellar-arrange"
      className="tabular"
    >
      <Arrange aria-hidden />
      {searching ? "Match" : finished ? "Finished" : current.short}
    </Button>
  );
  const jumpButton = (
    <Button
      variant="quiet"
      data-slot="cellar-arrange-jump"
      onClick={() => {
        setOpen(false);
        onJump();
      }}
    >
      Jump to a letter
    </Button>
  );
  const showStatus = (next: CellarStatus) => {
    setOpen(false);
    afterHistorySettles(() => onStatusChange(next));
  };
  const choices = (
    <>
      {desktop ? (
        // Cellars-desktop `shelf-arrange`: Show is three radio rows, counted.
        <div role="menu" aria-label="Show" className="flex flex-col">
          <p className="t-cap px-2 pt-1 text-ink-2">Show</p>
          {CELLAR_STATUSES.map((entry) => {
            const on = entry.value === status;
            return (
              <button
                key={entry.value}
                type="button"
                role="menuitemradio"
                aria-checked={on}
                aria-label={`${entry.label}, ${statusCounts[entry.value]}`}
                onClick={() => showStatus(entry.value)}
                className={cn(
                  "t-body flex min-h-12 w-full items-center justify-between gap-3 rounded-md px-2 text-left outline-none transition-colors duration-(--ca-dur-micro) ease-standard focus-visible:outline-2 focus-visible:outline-solid focus-visible:outline-act-ink active:bg-raised [@media(hover:hover)]:hover:bg-raised",
                  on ? "text-ink" : "text-ink-2",
                )}
              >
                {entry.label}
                <span className="flex items-center gap-3">
                  <span className="t-cap tabular text-ink-2">
                    {statusCounts[entry.value]}
                  </span>
                  <RadioMark on={on} />
                </span>
              </button>
            );
          })}
        </div>
      ) : (
        <SegmentedControl
          aria-label="Show"
          value={status}
          onValueChange={showStatus}
          options={CELLAR_STATUSES.map((entry) => ({
            value: entry.value,
            label: entry.label,
            count: statusCounts[entry.value],
          }))}
        />
      )}
      <div role="menu" aria-label="Group" className="flex flex-col">
        <p className="t-cap px-2 pt-1 text-ink-2">Group</p>
        {offered.filter((entry) => entry.group === "order").map(row)}
      </div>
      <div role="menu" aria-label="Sort" className="flex flex-col">
        <p className="t-cap px-2 pt-1 text-ink-2">Sort</p>
        {offered.filter((entry) => entry.group === "sort").map(row)}
      </div>
    </>
  );

  if (!desktop) {
    return (
      <>
        <Slot.Root
          aria-haspopup="dialog"
          aria-expanded={open}
          onClick={() => setOpen(!open)}
        >
          {trigger}
        </Slot.Root>
        <BottomSheet
          open={open}
          onOpenChange={setOpen}
          title="Arrange"
          hideTitle
        >
          <div
            className="flex flex-col gap-3 pb-2"
            data-slot="cellar-arrange-sheet"
          >
            <div
              data-slot="cellar-arrange-title"
              className="-mr-2 flex items-center justify-between gap-2 pt-3"
            >
              <p aria-hidden className="t-title font-light">
                Arrange
              </p>
              {jumpButton}
            </div>
            {choices}
          </div>
        </BottomSheet>
      </>
    );
  }

  return (
    <AnchoredSheet
      open={open}
      onOpenChange={setOpen}
      title="Arrange"
      align="end"
      tooltip={{ label: "Arrange" }}
      trigger={trigger}
    >
      <div
        className="flex flex-col gap-3 pb-2"
        data-slot="cellar-arrange-sheet"
      >
        {choices}
        <div className="border-edge border-t pt-2">{jumpButton}</div>
      </div>
    </AnchoredSheet>
  );
}

/**
 * A radio's mark (CEL-25; Cellars-Shelves `.rad`): 22 px, an `ink-3` ring
 * when off, a filled action disc with a check when on.
 */
function RadioMark({ on }: { on: boolean }) {
  return (
    <span
      aria-hidden
      data-slot="radio-mark"
      data-state={on ? "on" : "off"}
      className={cn(
        "flex size-[22px] shrink-0 items-center justify-center rounded-full",
        on
          ? "bg-primary text-primary-foreground"
          : "ring-[1.5px] ring-ink-3 ring-inset",
      )}
    >
      {on && <Check className="size-3 stroke-[2.5]" />}
    </span>
  );
}
