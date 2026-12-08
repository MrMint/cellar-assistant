"use client";

import { Barcode } from "@/components/app/icons";
import type { ExistingItem } from "@/components/common/OnboardingWizard/adapter";
import { Button } from "@/components/ui/button";
import { barcodeCard } from "./barcode-card";

/**
 * Capture-Camera `.bcard` (ADD-45, ADD-47): the one item a barcode named,
 * on an opaque card at the viewfinder's foot. Nothing is added until its
 * outlined `Add` (or the shutter, which files it with that photo, so the
 * shutter stays the one solid). A second code replaces it, and says so.
 */
export function BarcodeCard({
  card,
  replaced,
  onAdd,
}: {
  card: ExistingItem;
  replaced?: string;
  onAdd: () => void;
}) {
  const words = barcodeCard(card, replaced);
  return (
    <div
      role="status"
      data-slot="barcode-card"
      className="flex min-h-14 items-center gap-2.5 rounded-lg bg-card py-1.5 pr-1 pl-3 text-ink shadow-pop"
    >
      <Barcode aria-hidden className="size-6 shrink-0 text-ink-2" />
      <span className="flex min-w-0 flex-1 flex-col">
        <span className="truncate text-[16.5px] leading-[22px]">
          {words.title}
        </span>
        {words.was !== undefined && (
          <span data-slot="barcode-was" className="t-cap truncate text-ink-2">
            {words.was}
          </span>
        )}
        {words.sub !== "" && (
          <span className="t-cap tabular-nums truncate text-ink-2">
            {words.sub}
          </span>
        )}
      </span>
      <Button
        variant="outline"
        aria-label={words.addLabel}
        onClick={onAdd}
        className="mr-1.5 h-11 shrink-0 px-3.5"
      >
        {words.addText}
      </Button>
    </div>
  );
}
