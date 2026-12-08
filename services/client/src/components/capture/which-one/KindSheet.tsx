"use client";

import { BottomSheet } from "@/components/app/BottomSheet";
import { TypeGlyph } from "@/components/app/TypeChip";
import {
  type ApiItemType,
  itemTypeLabel,
} from "@/components/cellar-api/itemTypes";
import { Button } from "@/components/ui/button";
import { feedback } from "@/lib/feedback";
import { AskHead } from "./AskHead";

/**
 * FI1-18 (FR-11): the board's kind order (Capture-Camera `KINDS`, the kit's
 * order), not the catalogue's: Beer Wine Spirit / Coffee Tea Sake.
 */
export const KIND_SHEET_ORDER: readonly ApiItemType[] = [
  "BEER",
  "WINE",
  "SPIRIT",
  "COFFEE",
  "TEA",
  "SAKE",
];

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
      hideTitle
    >
      <div data-slot="kind-sheet" className="flex flex-col gap-3 pb-2">
        <AskHead
          photo={photo}
          title="What is it?"
          sub={name}
          from="Couldn’t tell from the label"
        />
        <fieldset className="m-0 grid min-w-0 grid-cols-3 gap-2 border-0 p-0">
          <legend className="sr-only">Kind</legend>
          {KIND_SHEET_ORDER.map((kind) => (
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
              className="flex min-h-19 flex-col items-center justify-center gap-1.5 rounded-lg border border-edge-2 text-ink outline-none transition-transform duration-(--ca-dur-micro) focus-visible:outline-2 focus-visible:outline-act-ink active:scale-97 active:bg-raised motion-reduce:active:scale-100"
            >
              {/* The board's glyphs are ink (`--glyph`), not the kind's tint. */}
              <TypeGlyph type={kind} className="size-6 text-glyph" />
              <span className="t-head">{itemTypeLabel(kind)}</span>
            </button>
          ))}
        </fieldset>
        {/* The board's text action, centred under the grid; outlined (FR-1). */}
        <Button
          variant="outline"
          className="self-center"
          onClick={() => onOpenChange(false)}
        >
          Finish later
        </Button>
      </div>
    </BottomSheet>
  );
}
