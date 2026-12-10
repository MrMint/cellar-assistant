"use client";

import { BottomSheet } from "@/components/app/BottomSheet";
import { Button } from "@/components/ui/button";
import { useWhichOne, WhichOneBody, type WhichOneOptions } from "./useWhichOne";

export type WhichOneSheetProps = Omit<WhichOneOptions, "active" | "close"> & {
  open: boolean;
  onOpenChange: (open: boolean) => void;
};

/**
 * MC-whichone-sheet (ADD-41, H5-3, PLC-78): `Which one?` — my photo, what the
 * read is sure of, then the catalogue's look-alikes as rows ending in `Add`
 * or `Add one more` (a bottle of it is already in that cellar). Footer:
 * `Finish later` (closes; the photo stays on the strip and in To finish) and
 * `None of these` (the draft sheet).
 *
 * Driven by the candidate list and its order alone: no confidence threshold
 * decides what shows, so the list may be one row (`quick-add`, titled
 * `In Home Cellar already` when it is there) or four.
 */
export function WhichOneSheet({
  open,
  onOpenChange,
  ...options
}: WhichOneSheetProps) {
  const state = useWhichOne({
    ...options,
    active: open,
    close: () => onOpenChange(false),
  });
  return (
    <BottomSheet
      open={open}
      onOpenChange={onOpenChange}
      title={state.title}
      hideTitle
      footer={
        <div className="grid grid-cols-2 gap-2">
          <Button variant="outline" onClick={() => onOpenChange(false)}>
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
      }
    >
      <WhichOneBody state={state} />
    </BottomSheet>
  );
}
