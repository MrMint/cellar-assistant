"use client";

import { FilterChip } from "@/components/app/FilterChip";
import { ChevronDown } from "@/components/app/icons";
import { Button } from "@/components/ui/button";
import { feedback } from "@/lib/feedback";
import { type ChipKey, drinks, type NeedChip, PICK_WORDS } from "./finish-many";

/**
 * Finish-many: one chip per thing that is missing, most first. A press shows
 * only those, another shows all again; the pressed one leads the row.
 */
export function NeedChips({
  chips,
  pressed,
  onPress,
}: {
  chips: readonly NeedChip[];
  pressed: ChipKey | null;
  onPress: (key: ChipKey | null) => void;
}) {
  const ordered = [
    ...chips.filter(({ key }) => key === pressed),
    ...chips.filter(({ key }) => key !== pressed),
  ];
  return (
    <fieldset
      aria-label="What is missing"
      data-slot="need-chips"
      className="-mx-4 m-0 flex min-w-0 gap-2 overflow-x-auto border-0 px-4 py-1 [scrollbar-width:none] md:mx-0 md:flex-wrap md:px-0"
    >
      {ordered.map(({ key, word, count }) => (
        <FilterChip
          key={key}
          selected={key === pressed}
          count={count}
          onClick={() => onPress(key === pressed ? null : key)}
        >
          {word}
        </FilterChip>
      ))}
    </fieldset>
  );
}

/** Over a pressed chip's list: "22 drinks", and one answer for them all. */
export function NeedHead({
  chip,
  busy,
  offline,
  onPick,
}: {
  chip: NeedChip;
  busy: boolean;
  offline: boolean;
  onPick: () => void;
}) {
  return (
    <div className="flex min-h-11 items-center justify-between gap-3">
      <h2 className="t-section tabular m-0 min-w-0 text-ink">
        {drinks(chip.count)}
      </h2>
      {chip.pick !== null && (
        <Button
          variant="outline"
          aria-haspopup="dialog"
          aria-busy={busy || undefined}
          disabled={busy || offline}
          onClick={() => {
            feedback("press");
            onPick();
          }}
        >
          {PICK_WORDS[chip.pick]} for all
          <ChevronDown aria-hidden />
        </Button>
      )}
    </div>
  );
}
