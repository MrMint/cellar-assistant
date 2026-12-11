"use client";

import { type KeyboardEvent, useRef, useState } from "react";
import { Arrange, Check, ICON_STROKE } from "@/components/app/icons";
import { Button } from "@/components/ui/button";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import { feedback } from "@/lib/feedback";
import { cn } from "@/lib/utils";
import { LIST_ORDERS, type ListOrder, listOrderLabel } from "./panels";

export type ListSortPopoverProps = {
  value: ListOrder;
  onValueChange: (order: ListOrder) => void;
  /**
   * Orders that cannot apply now (Nearest before your point is known): drawn
   * off, never chosen.
   */
  unavailable?: readonly ListOrder[];
  /** Controlled open, so the page's S key can open it; uncontrolled if absent. */
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
  className?: string;
};

/**
 * DSB-61, Lists-desktop `arrange`: the toolbar's Order button and its 280
 * popover, a listbox of By rank / Nearest / By city / Crowd's rating, the
 * chosen one with a filled radio. Arrow keys walk the options, Enter or
 * Space chooses, Esc closes (Radix) and focus returns to the button.
 */
export function ListSortPopover({
  value,
  onValueChange,
  unavailable = [],
  open: openProp,
  onOpenChange,
  className,
}: ListSortPopoverProps) {
  const [openState, setOpenState] = useState(false);
  const open = openProp ?? openState;
  const setOpen = (next: boolean) => {
    if (openProp === undefined) setOpenState(next);
    onOpenChange?.(next);
  };
  const options = useRef<(HTMLDivElement | null)[]>([]);
  const chosenIndex = Math.max(
    0,
    LIST_ORDERS.findIndex((o) => o.value === value),
  );

  const choose = (order: ListOrder) => {
    if (unavailable.includes(order)) {
      feedback("refuse");
      return;
    }
    feedback("tick");
    onValueChange(order);
    setOpen(false);
  };

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    const at = options.current.indexOf(
      document.activeElement as HTMLDivElement | null,
    );
    const last = LIST_ORDERS.length - 1;
    const go = (i: number) => {
      event.preventDefault();
      options.current[i]?.focus();
    };
    if (event.key === "ArrowDown") go(at < 0 || at === last ? 0 : at + 1);
    else if (event.key === "ArrowUp") go(at <= 0 ? last : at - 1);
    else if (event.key === "Home") go(0);
    else if (event.key === "End") go(last);
    else if (event.key === "Enter" || event.key === " ") {
      const option = LIST_ORDERS[at];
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
          aria-keyshortcuts="S"
          aria-haspopup="listbox"
          className={className}
        >
          <Arrange aria-hidden strokeWidth={ICON_STROKE} />
          {listOrderLabel(value)}
        </Button>
      </PopoverTrigger>
      <PopoverContent
        // F-100: Radix draws a dialog; it needs a name of its own.
        aria-label="Order"
        align="start"
        className="w-70 p-1.5"
        onOpenAutoFocus={(event) => {
          event.preventDefault();
          options.current[chosenIndex]?.focus();
        }}
      >
        <div
          role="listbox"
          aria-label="Arrange by"
          tabIndex={-1}
          onKeyDown={onKeyDown}
          className="flex flex-col outline-none"
        >
          {LIST_ORDERS.map((option, i) => {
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
                <span className="t-body flex-1">{option.label}</span>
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
