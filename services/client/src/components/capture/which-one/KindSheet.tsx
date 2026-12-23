"use client";

import { BottomSheet } from "@/components/app/BottomSheet";
import {
  ICON_STROKE,
  MenuKind as Menu,
  RecipeKind as Recipe,
} from "@/components/app/icons";
import { TypeGlyph } from "@/components/app/TypeChip";
import {
  type ApiItemType,
  itemTypeLabel,
} from "@/components/cellar-api/itemTypes";
import { Button } from "@/components/ui/button";
import { feedback } from "@/lib/feedback";
import { cn } from "@/lib/utils";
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
  /**
   * Decisions I: the router's ask. Its second row offers `Menu` and
   * `Recipe` (minus the one the photo is in); a tap moves the photo there.
   */
  modes?: readonly ("menu" | "recipe")[];
  onPickMode?: (mode: "menu" | "recipe") => void;
  /** Where the claim came from; default `Couldn’t tell from the label`; null, no label. */
  from?: string | null;
  /** The text action under the grid; default `Finish later`, which closes. */
  later?: { label: string; onClick: () => void };
  /** HOME-21: a saved draft can be thrown out from here (To finish). */
  onDelete?: () => void;
};

const MODE_WORD = { menu: "Menu", recipe: "Recipe" } as const;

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
  modes = [],
  onPickMode,
  from = "Couldn’t tell from the label",
  later,
  onDelete,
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
          {...(from === null ? {} : { from })}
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
              className="flex min-h-19 flex-col items-center justify-center gap-1.5 rounded-lg border border-edge-2 text-ink outline-none transition-transform duration-(--ca-dur-micro) focus-visible:outline-2 focus-visible:outline-solid focus-visible:outline-act-ink active:scale-97 active:bg-raised motion-reduce:active:scale-100"
            >
              {/* The board's glyphs are ink (`--glyph`), not the kind's tint. */}
              <TypeGlyph type={kind} className="size-6 text-glyph" />
              <span className="t-head">{itemTypeLabel(kind)}</span>
            </button>
          ))}
        </fieldset>
        {modes.length > 0 && onPickMode !== undefined && (
          // Capture-Scan `cant-tell-sheet`: `Menu` · `Recipe`, the same 44 px
          // cells as the kinds; the recipe's glyph is never Sake's cup.
          <div
            data-slot="kind-modes"
            className={cn(
              "grid gap-2",
              modes.length > 1 ? "grid-cols-2" : "grid-cols-1",
            )}
          >
            {modes.map((mode) => {
              const Glyph = mode === "menu" ? Menu : Recipe;
              return (
                <button
                  key={mode}
                  type="button"
                  data-slot="kind-mode"
                  onClick={() => {
                    feedback("press");
                    onPickMode(mode);
                  }}
                  className="flex min-h-14 items-center justify-center gap-2 rounded-lg border border-edge-2 text-ink outline-none transition-transform duration-(--ca-dur-micro) focus-visible:outline-2 focus-visible:outline-solid focus-visible:outline-act-ink active:scale-97 active:bg-raised motion-reduce:active:scale-100"
                >
                  <Glyph
                    aria-hidden
                    strokeWidth={ICON_STROKE}
                    className="size-6 text-glyph"
                  />
                  <span className="t-head">{MODE_WORD[mode]}</span>
                </button>
              );
            })}
          </div>
        )}
        {/* The board's text action, centred under the grid; outlined (FR-1). */}
        <div className="flex flex-wrap justify-center gap-2">
          <Button
            variant="outline"
            onClick={() => {
              if (later === undefined) onOpenChange(false);
              else later.onClick();
            }}
          >
            {later?.label ?? "Finish later"}
          </Button>
          {onDelete !== undefined && (
            <Button
              variant="outline"
              className="border-danger text-danger"
              onClick={onDelete}
            >
              Delete draft
            </Button>
          )}
        </div>
      </div>
    </BottomSheet>
  );
}
