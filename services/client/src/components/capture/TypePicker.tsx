"use client";

import { ToggleGroup as ToggleGroupPrimitive } from "radix-ui";
import { itemTypeTokens, TypeGlyph } from "@/components/app/TypeChip";
import type { ApiItemType } from "@/components/cellar-api/itemTypes";
import { feedback } from "@/lib/feedback";
import { cn } from "@/lib/utils";
import { KIND_SHEET_ORDER } from "./which-one/KindSheet";

/**
 * Which of the six types the shutter reads the label as (X05). The person
 * says it — there is no classifier call (D25) — and it opens on the last one
 * they used. Two rows of three glyph + word chips, in What is it?'s order, so
 * all six show on a phone (CAPTURE-46); a glyph never stands alone on touch.
 * Radix's single toggle group, so it is a `radiogroup` that arrows move
 * through and that cannot be tapped into "nothing".
 */
export function TypePicker({
  value,
  onValueChange,
  className,
}: {
  value: ApiItemType;
  onValueChange: (type: ApiItemType) => void;
  className?: string;
}) {
  return (
    <ToggleGroupPrimitive.Root
      type="single"
      value={value}
      onValueChange={(next) => {
        if (next === "") return;
        feedback("tick");
        onValueChange(next as ApiItemType);
      }}
      aria-label="What are you adding?"
      data-slot="type-picker"
      data-vaul-no-drag=""
      className={cn("grid grid-cols-3 gap-2 py-1", className)}
    >
      {KIND_SHEET_ORDER.map((type) => (
        <ToggleGroupPrimitive.Item
          key={type}
          value={type}
          data-slot="type-option"
          className={cn(
            "group t-body relative inline-flex h-11 min-w-0 items-center justify-center gap-1.5 whitespace-nowrap rounded-lg border border-edge-2 px-2 text-ink-2 outline-none transition-[color,background-color,transform] duration-(--ca-dur-micro) ease-standard focus-visible:outline-2 focus-visible:outline-solid focus-visible:outline-act-ink active:scale-97 motion-reduce:active:scale-100",
            "data-[state=on]:bg-sel data-[state=on]:text-ink",
          )}
        >
          <TypeGlyph type={type} className="text-glyph" />
          {itemTypeTokens[type].label}
        </ToggleGroupPrimitive.Item>
      ))}
    </ToggleGroupPrimitive.Root>
  );
}
