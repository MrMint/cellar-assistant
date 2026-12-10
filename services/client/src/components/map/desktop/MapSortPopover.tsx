"use client";

import { type KeyboardEvent, useRef, useState } from "react";
import { Check, ChevronDown, ICON_STROKE } from "@/components/app/icons";
import { Button } from "@/components/ui/button";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import { feedback } from "@/lib/feedback";
import { cn } from "@/lib/utils";
import type { MapSort } from "./map-desk";

/** The panel's orders, in the board's order (Map-desktop `sort-open`). */
export const MAP_SORTS: readonly { value: MapSort; label: string }[] = [
  { value: "nearest", label: "Nearest" },
  { value: "rank", label: "By rank" },
  { value: "name", label: "Name" },
  { value: "added", label: "Recently added" },
];

export const mapSortLabel = (sort: MapSort): string =>
  MAP_SORTS.find((option) => option.value === sort)?.label ?? "Nearest";

/**
 * DSB-13, Map-desktop `sort-open`: the panel head's sort button ("Nearest"
 * and a chevron) and its 280 popover, the same listbox as Lists' arrange
 * (DSB-61): the chosen order with a filled radio, arrows walk the options,
 * Enter or Space chooses, Esc closes (Radix) and focus goes back to the
 * button. S opens it (the panel's key, through `open`).
 */
export function MapSortPopover({
  value,
  onValueChange,
  unavailable = [],
  unavailableNote,
  open: openProp,
  onOpenChange,
  className,
}: {
  value: MapSort;
  onValueChange: (sort: MapSort) => void;
  /** Orders that cannot apply now (Nearest before a position): drawn off. */
  unavailable?: readonly MapSort[];
  /** Why an order is off ("Needs your location"), drawn under it. */
  unavailableNote?: string;
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
  className?: string;
}) {
  const [openState, setOpenState] = useState(false);
  const open = openProp ?? openState;
  const setOpen = (next: boolean) => {
    if (openProp === undefined) setOpenState(next);
    onOpenChange?.(next);
  };
  const options = useRef<(HTMLDivElement | null)[]>([]);
  const chosenIndex = Math.max(
    0,
    MAP_SORTS.findIndex((option) => option.value === value),
  );

  const choose = (sort: MapSort) => {
    if (unavailable.includes(sort)) {
      feedback("refuse");
      return;
    }
    feedback("tick");
    onValueChange(sort);
    setOpen(false);
  };

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    const at = options.current.indexOf(
      document.activeElement as HTMLDivElement | null,
    );
    const last = MAP_SORTS.length - 1;
    const go = (i: number) => {
      event.preventDefault();
      options.current[i]?.focus();
    };
    if (event.key === "ArrowDown") go(at < 0 || at === last ? 0 : at + 1);
    else if (event.key === "ArrowUp") go(at <= 0 ? last : at - 1);
    else if (event.key === "Home") go(0);
    else if (event.key === "End") go(last);
    else if (event.key === "Enter" || event.key === " ") {
      const option = MAP_SORTS[at];
      if (option === undefined) return;
      event.preventDefault();
      choose(option.value);
    }
  };

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button
          variant="outline"
          aria-label={`Sort: ${mapSortLabel(value)}`}
          aria-keyshortcuts="S"
          aria-haspopup="listbox"
          className={className}
        >
          {mapSortLabel(value)}
          <ChevronDown aria-hidden strokeWidth={ICON_STROKE} />
        </Button>
      </PopoverTrigger>
      <PopoverContent
        align="end"
        className="w-70 p-1.5"
        onOpenAutoFocus={(event) => {
          event.preventDefault();
          options.current[chosenIndex]?.focus();
        }}
      >
        <div
          role="listbox"
          aria-label="Sort by"
          tabIndex={-1}
          onKeyDown={onKeyDown}
          className="flex flex-col outline-none"
        >
          {MAP_SORTS.map((option, i) => {
            const on = option.value === value;
            const off = unavailable.includes(option.value);
            return (
              // biome-ignore lint/a11y/useKeyWithClickEvents: the listbox's onKeyDown answers Enter and Space for every option.
              <div
                key={option.value}
                ref={(el) => {
                  options.current[i] = el;
                }}
                role="option"
                aria-selected={on}
                aria-disabled={off || undefined}
                tabIndex={-1}
                onClick={() => choose(option.value)}
                className={cn(
                  "flex min-h-11 cursor-default items-center gap-3 rounded-md px-3 text-ink outline-none focus-visible:bg-sel [@media(hover:hover)]:hover:bg-sel",
                  off && "text-ink-3",
                )}
              >
                <span className="flex flex-1 flex-col">
                  <span className="t-body">{option.label}</span>
                  {off && unavailableNote !== undefined && (
                    <span className="t-cap text-ink-2">{unavailableNote}</span>
                  )}
                </span>
                <span
                  aria-hidden
                  className={cn(
                    "flex size-5.5 shrink-0 items-center justify-center rounded-full ring-[1.5px] ring-ink-3 ring-inset",
                    on && "bg-primary text-primary-foreground ring-act-ink",
                  )}
                >
                  {on && <Check className="size-4" strokeWidth={2} />}
                </span>
              </div>
            );
          })}
        </div>
      </PopoverContent>
    </Popover>
  );
}
