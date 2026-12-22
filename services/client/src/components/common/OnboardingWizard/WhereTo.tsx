"use client";

import { useState } from "react";
import type { AddableCellar } from "@/components/capture/CellarPicker";
import { AddToButton, AddToSheet } from "@/components/drafts/FinishOneSheet";
import { Button } from "@/components/ui/button";

/**
 * The cellar a saved draft's bottle goes to, or none (L3), in To finish's own
 * control. `value`: null is no cellar, chosen; undefined is not chosen yet.
 */
export function WhereTo({
  cellars,
  value,
  onValueChange,
}: {
  cellars: readonly AddableCellar[];
  value: string | null | undefined;
  onValueChange: (cellarId: string | null) => void;
}) {
  const [open, setOpen] = useState(false);
  const [only, ...others] = cellars;
  // The one cellar left isn't chosen yet, so its button names it. With none
  // left (the only one refused), going without is the way on.
  if (
    others.length === 0 &&
    value !== null &&
    (only === undefined || value !== only.id)
  ) {
    return (
      <div className="flex max-w-full flex-wrap items-center gap-2">
        {only !== undefined && (
          <Button variant="outline" onClick={() => onValueChange(only.id)}>
            Add to {only.name}
          </Button>
        )}
        <Button variant="outline" onClick={() => onValueChange(null)}>
          Don’t add to a cellar
        </Button>
      </div>
    );
  }
  const into =
    value === null || cellars.some(({ id }) => id === value)
      ? value
      : undefined;
  return (
    <>
      <AddToButton
        cellars={cellars}
        into={into}
        onClick={() => setOpen(true)}
      />
      <AddToSheet
        open={open}
        onOpenChange={setOpen}
        cellars={cellars}
        value={into}
        onPick={(cellarId) => {
          setOpen(false);
          onValueChange(cellarId);
        }}
      />
    </>
  );
}
