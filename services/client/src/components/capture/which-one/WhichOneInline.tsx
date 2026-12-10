"use client";

import { IconButton } from "@/components/app/IconButton";
import { Back, ICON_STROKE } from "@/components/app/icons";
import { Button } from "@/components/ui/button";
import { useWhichOne, WhichOneBody, type WhichOneOptions } from "./useWhichOne";

export type WhichOneInlineProps = Omit<WhichOneOptions, "active" | "close"> & {
  /** Back and Finish later: the run list again; the row keeps its ask. */
  onBack: () => void;
};

/**
 * Add-desktop `add-which`: `Which one?` inline in the Add dialog, with a back
 * arrow, the read, and the look-alikes; the best match's Add is the one teal
 * primary (A82). Footer: Finish later · None of these.
 */
export function WhichOneInline({ onBack, ...options }: WhichOneInlineProps) {
  const state = useWhichOne({ ...options, active: true, close: onBack });
  return (
    <section
      aria-labelledby="which-one-inline-title"
      data-slot="which-one-inline"
      className="flex min-h-0 flex-col gap-3"
    >
      <div className="flex items-center gap-2">
        <IconButton aria-label="Back to the photos" onClick={onBack}>
          <Back className="size-5" strokeWidth={ICON_STROKE} />
        </IconButton>
        <h3 id="which-one-inline-title" className="t-head text-ink">
          {state.title}
        </h3>
      </div>
      <div className="min-h-0 overflow-y-auto">
        <WhichOneBody state={state} primaryFirst />
      </div>
      <div className="flex justify-end gap-2">
        <Button variant="outline" onClick={onBack}>
          Finish later
        </Button>
        <Button
          variant="outline"
          aria-busy={state.busy === "none" || undefined}
          onClick={() => void state.none()}
        >
          None of these
        </Button>
      </div>
    </section>
  );
}
