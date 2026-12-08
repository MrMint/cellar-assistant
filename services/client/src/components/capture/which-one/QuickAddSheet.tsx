"use client";

import { useState } from "react";
import { BottomSheet } from "@/components/app/BottomSheet";
import { TypeGlyph } from "@/components/app/TypeChip";
import type { ApiItemType } from "@/components/cellar-api/itemTypes";
import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/ui/spinner";
import { feedback } from "@/lib/feedback";
import type { QuickAddWords } from "./quick-add";

/**
 * Capture-Place `quick-add` (PLC-78): one catalog hit for the read, as a
 * sheet — the title, the hit (photo, name, `year · style · maker`), then
 * `Not this` (the draft) and a solid `Add one more`. Nothing counts down and
 * nothing lands by itself: the tap is the answer (no surprise actions).
 */
export function QuickAddSheet({
  words,
  name,
  itemType,
  photo,
  onConfirm,
  onNotThis,
}: {
  words: QuickAddWords;
  name: string;
  itemType: ApiItemType;
  photo?: string;
  onConfirm: () => void;
  onNotThis: () => void;
}) {
  const [busy, setBusy] = useState(false);
  return (
    <BottomSheet
      open
      // Closing it any other way is "Not this": the draft, nothing filed.
      onOpenChange={(open) => {
        if (!open && !busy) onNotThis();
      }}
      title={words.title}
      footer={
        <div className="flex items-center justify-end gap-2">
          <Button
            variant="quiet"
            disabled={busy}
            onClick={() => {
              feedback("press");
              onNotThis();
            }}
          >
            Not this
          </Button>
          <Button
            aria-busy={busy || undefined}
            onClick={() => {
              if (busy) return;
              setBusy(true);
              onConfirm();
            }}
            className="relative"
          >
            <span className={busy ? "invisible" : undefined}>
              {words.confirmText}
            </span>
            {busy && (
              <Spinner aria-hidden className="absolute inset-0 m-auto size-4" />
            )}
          </Button>
        </div>
      }
    >
      <div data-slot="quick-add-hit" className="flex items-center gap-3 pb-2">
        <span className="flex h-16 w-12 shrink-0 items-center justify-center overflow-hidden rounded-[4px] bg-raised text-ink-2">
          {photo === undefined ? (
            <TypeGlyph type={itemType} className="size-6" />
          ) : (
            // biome-ignore lint/performance/noImgElement: the capture (a data URL) or its presigned file URL.
            <img src={photo} alt="" className="size-full object-cover" />
          )}
        </span>
        <span className="flex min-w-0 flex-1 flex-col">
          <span className="line-clamp-2 text-[16.5px] leading-[22px] text-ink">
            {name}
          </span>
          {words.meta !== "" && (
            <span className="t-cap tabular-nums truncate text-ink-2">
              {words.meta}
            </span>
          )}
        </span>
      </div>
    </BottomSheet>
  );
}
