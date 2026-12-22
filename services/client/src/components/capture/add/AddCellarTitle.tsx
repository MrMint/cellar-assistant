"use client";

import { useState } from "react";
import { Check, ChevronDown } from "@/components/app/icons";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import { cn } from "@/lib/utils";
import { type AddableCellar, cellarMeta } from "../CellarPicker";

const OPTION =
  "flex min-h-11 w-full items-center gap-2 rounded-md px-3 py-1.5 text-left outline-none hover:bg-raised focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset";

/**
 * Add-desktop `add`: the dialog's title is the cellar picker, "Add to Home
 * Cellar ▾" (Departures: a title button keeps the context in view). It opens
 * a 280 popover listing only the cellars the viewer may add to, then "Don't
 * add to a cellar" (V1-8, L3), as the phone's sheet does.
 */
export function AddCellarTitle({
  cellars,
  value,
  none = false,
  onValueChange,
}: {
  cellars: readonly AddableCellar[];
  value: string | null;
  /** "Don't add to a cellar" was picked. */
  none?: boolean;
  /** A cellar, or null for none. */
  onValueChange: (cellarId: string | null) => void;
}) {
  const [open, setOpen] = useState(false);
  const current = cellars.find((cellar) => cellar.id === value);
  const title = none
    ? "Add to the catalog"
    : current === undefined
      ? "Add"
      : `Add to ${current.name}`;
  if (cellars.length === 0) {
    return <h2 className="t-quote line-clamp-1 text-ink">{title}</h2>;
  }
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <button
          type="button"
          aria-haspopup="listbox"
          aria-label={`${title}, change cellar`}
          className="-ml-2 flex min-h-11 min-w-0 items-center gap-1 rounded-md px-2 text-ink outline-none hover:bg-raised focus-visible:ring-2 focus-visible:ring-ring"
        >
          <span className="t-quote line-clamp-1 text-left">{title}</span>
          <ChevronDown aria-hidden className="size-5 shrink-0" />
        </button>
      </PopoverTrigger>
      <PopoverContent align="start" className="w-70 p-1">
        <div role="listbox" aria-label="Cellar">
          {cellars.map((cellar) => {
            const selected = cellar.id === value;
            const meta = cellarMeta(cellar);
            return (
              <button
                key={cellar.id}
                type="button"
                role="option"
                aria-selected={selected}
                onClick={() => {
                  onValueChange(cellar.id);
                  setOpen(false);
                }}
                className={cn(OPTION, selected && "bg-sel")}
              >
                <span className="flex min-w-0 flex-1 flex-col">
                  <span className="t-body line-clamp-1 text-ink">
                    {cellar.name}
                  </span>
                  {meta !== null && (
                    <span className="t-cap line-clamp-1 text-ink-2">
                      {meta}
                    </span>
                  )}
                </span>
                {selected && <Check aria-hidden className="size-5 text-ink" />}
              </button>
            );
          })}
          <button
            type="button"
            role="option"
            aria-selected={none}
            onClick={() => {
              onValueChange(null);
              setOpen(false);
            }}
            className={cn(OPTION, none && "bg-sel")}
          >
            <span className="flex min-w-0 flex-1 flex-col">
              <span className="t-body text-ink">
                Don&rsquo;t add to a cellar
              </span>
              <span className="t-cap text-ink-2">Just the catalog</span>
            </span>
            {none && <Check aria-hidden className="size-5 text-ink" />}
          </button>
        </div>
      </PopoverContent>
    </Popover>
  );
}
