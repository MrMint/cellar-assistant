"use client";

import { useState } from "react";
import { Check, ChevronDown } from "@/components/app/icons";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import { feedback } from "@/lib/feedback";
import { cn } from "@/lib/utils";
import { type AddableCellar, cellarMeta } from "../CellarPicker";

/**
 * Add-desktop `import-map`, Q-30: one cellar per file, "Into Home Cellar ▾",
 * a 280 popover of the cellars the viewer may add to (the Add dialog's
 * title picker in the import's words). With one cellar it is plain text.
 */
export function IntoCellar({
  cellars,
  value,
  onValueChange,
  verb = "Into",
}: {
  cellars: readonly AddableCellar[];
  value: string | null;
  onValueChange: (cellarId: string) => void;
  /** Type it says "Add to Home Cellar" (V1-30). */
  verb?: "Into" | "Add to";
}) {
  const [open, setOpen] = useState(false);
  const current = cellars.find((cellar) => cellar.id === value);
  const words =
    current === undefined ? "Pick a cellar" : `${verb} ${current.name}`;
  if (cellars.length < 2) {
    return <span className="t-cap line-clamp-2 text-ink-2">{words}</span>;
  }
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <button
          type="button"
          aria-haspopup="listbox"
          aria-label={`${words}, change cellar`}
          className="flex min-h-10 min-w-0 items-center gap-1 rounded-md border border-edge-2 pr-2 pl-3.5 text-ink outline-none hover:bg-raised focus-visible:ring-2 focus-visible:ring-ring"
        >
          <span className="t-head line-clamp-1">{words}</span>
          <ChevronDown aria-hidden className="size-5 shrink-0" />
        </button>
      </PopoverTrigger>
      <PopoverContent align="end" className="w-70 p-1">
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
                  feedback("detent");
                  onValueChange(cellar.id);
                  setOpen(false);
                }}
                className={cn(
                  "flex min-h-12 w-full items-center gap-3 rounded-md px-3 text-left outline-none hover:bg-raised focus-visible:ring-2 focus-visible:ring-ring",
                  selected && "bg-raised",
                )}
              >
                <span className="flex min-w-0 grow flex-col">
                  <span className="t-body line-clamp-1 text-ink">
                    {cellar.name}
                  </span>
                  {meta !== null && (
                    <span className="t-cap text-ink-2">{meta}</span>
                  )}
                </span>
                {selected && (
                  <Check aria-hidden className="size-5 shrink-0 text-ink" />
                )}
              </button>
            );
          })}
        </div>
      </PopoverContent>
    </Popover>
  );
}
