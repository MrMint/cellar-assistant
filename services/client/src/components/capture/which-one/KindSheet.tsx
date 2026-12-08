"use client";

import { BottomSheet } from "@/components/app/BottomSheet";
import { TypeGlyph } from "@/components/app/TypeChip";
import {
  type ApiItemType,
  ITEM_TYPES,
  itemTypeLabel,
} from "@/components/cellar-api/itemTypes";
import { Button } from "@/components/ui/button";
import { feedback } from "@/lib/feedback";

export type KindSheetProps = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** The photo as taken, when the page still has it. */
  photo?: string;
  /** What the read found, if anything (a name with no kind). */
  name?: string;
  /** A kind tapped: the draft goes on as that kind. */
  onPick: (kind: ApiItemType) => void;
};

/**
 * `What is it?` (ADD-43, A49): six equal buttons in a 3×2 grid, none
 * selected — nothing preselects a kind (Capture-Camera § Rules). A tap is
 * the answer; `Finish later` closes, and the photo stays on the strip and in
 * To finish.
 */
export function KindSheet({
  open,
  onOpenChange,
  photo,
  name,
  onPick,
}: KindSheetProps) {
  return (
    <BottomSheet
      open={open}
      onOpenChange={onOpenChange}
      title="What is it?"
      footer={
        <Button variant="outline" onClick={() => onOpenChange(false)}>
          Finish later
        </Button>
      }
    >
      <div data-slot="kind-sheet" className="flex flex-col gap-3 pb-2">
        {(photo !== undefined || name !== undefined) && (
          <div className="flex items-center gap-3">
            {photo !== undefined && (
              // biome-ignore lint/performance/noImgElement: the capture (a data URL) or its presigned file URL.
              <img
                src={photo}
                alt="As shot"
                className="h-16 w-12 shrink-0 rounded-[4px] object-cover"
              />
            )}
            {name !== undefined && (
              <p className="text-[16.5px] leading-[22px] text-ink">{name}</p>
            )}
          </div>
        )}
        <fieldset className="m-0 grid min-w-0 grid-cols-3 gap-2 border-0 p-0">
          <legend className="sr-only">Kind</legend>
          {ITEM_TYPES.map((kind) => (
            <button
              key={kind}
              type="button"
              data-slot="kind-button"
              onClick={() => {
                feedback("press");
                onPick(kind);
              }}
              // A control keeps a 3:1 boundary: an edge-2 outline on the
              // sheet, a raised fill while pressed; none is ever selected.
              className="flex min-h-18 flex-col items-center justify-center gap-1.5 rounded-md border border-edge-2 text-ink outline-none transition-transform duration-(--ca-dur-micro) focus-visible:outline-2 focus-visible:outline-act-ink active:scale-97 active:bg-raised motion-reduce:active:scale-100"
            >
              <TypeGlyph type={kind} className="size-6" />
              <span className="t-cap">{itemTypeLabel(kind)}</span>
            </button>
          ))}
        </fieldset>
      </div>
    </BottomSheet>
  );
}
