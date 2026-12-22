"use client";

import type { AddableCellar } from "@/components/capture/CellarPicker";
import { IntoCellar } from "@/components/capture/import/IntoCellar";
import { Button } from "@/components/ui/button";

/** The cellar a saved draft's bottle goes to: "Pick a cellar" with none yet. */
export function WhereTo({
  cellars,
  value,
  onValueChange,
}: {
  cellars: readonly AddableCellar[];
  value: string | undefined;
  onValueChange: (cellarId: string) => void;
}) {
  const [only, ...others] = cellars;
  if (only === undefined) return null;
  // One cellar is plain text in `IntoCellar`, so not chosen yet it's a button.
  if (others.length === 0 && value !== only.id) {
    return (
      <Button variant="outline" onClick={() => onValueChange(only.id)}>
        Add to {only.name}
      </Button>
    );
  }
  return (
    <div data-slot="where-to" className="[&>button]:min-h-11">
      <IntoCellar
        cellars={cellars}
        value={value ?? null}
        onValueChange={onValueChange}
        verb="Add to"
      />
    </div>
  );
}
