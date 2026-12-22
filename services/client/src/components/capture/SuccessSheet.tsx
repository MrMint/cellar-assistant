"use client";

import { BottomSheet } from "@/components/app/BottomSheet";
import { Add, Camera, Success, Warning } from "@/components/app/icons";
import { TypeGlyph } from "@/components/app/TypeChip";
import type { ApiItemType } from "@/components/cellar-api/itemTypes";
import { typeWords } from "@/components/drink-log/type-words";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { feedback } from "@/lib/feedback";

export type SuccessSheetProps = {
  open: boolean;
  itemType: ApiItemType;
  /** The filed item's name, when known. */
  itemName?: string;
  /** The cellar the bottle went into; absent when only the item was made. */
  cellarName?: string;
  /** With no cellar: the catalog had the drink already, so none was added. */
  known?: boolean;
  /** Bottles of it you now have, this one included; said from two up. */
  owned?: number;
  /** H-77: how many bottles this add filed. */
  added?: number;
  /** YA-3: how many of those an earlier add had put in already. */
  alreadyIn?: number;
  /** The front-label photo, as the thumbnail (a data URL or a file URL). */
  photo?: string;
  /** The item was saved but its photo was not. */
  imageError?: string;
  onSnapAnother: () => void;
  /**
   * Capture-Place: one-tap Undo of the +1: that bottle alone comes back out.
   * With no bottle, it puts the draft back on To finish.
   */
  onUndo?: () => void;
  /** Dismissing the sheet, "View bottle", and "View item" with no bottle. */
  onDone: () => void;
};

/**
 * N21's real ending (design §5 moment 3, "Into the cellar", before its
 * choreography lands): **+1 bottle**, then what people do next — snap
 * another (a haul is several bottles) or view the bottle, whose page opens it
 * in one tap. The sheet itself uncorks nothing (X06), so it says "View
 * bottle", not "Open it" (START-13). Dismissing it also lands on the bottle;
 * with no cellar the second action is "View item".
 *
 * The check pops in (≤ 400 ms, under the celebrate budget); under reduced
 * motion it simply is there (design §4.9).
 */
export function SuccessSheet({
  open,
  itemType,
  itemName,
  cellarName,
  known = false,
  owned = 0,
  added: filed = 1,
  alreadyIn = 0,
  photo,
  imageError,
  onSnapAnother,
  onUndo,
  onDone,
}: SuccessSheetProps) {
  const inCellar = cellarName !== undefined;
  // V1-13: coffee and tea come in bags.
  const { container, containers } = typeWords(itemType);
  const added = Math.max(0, filed - alreadyIn);
  const several = filed > 1;
  // W-21: "Snap another" only after a photo; a typed-in add goes again the
  // same way it came. "Add something else" (CAPTURE-44): "Add another" is one
  // more of this bottle everywhere else.
  const photographed = photo !== undefined;
  return (
    <BottomSheet
      open={open}
      onOpenChange={(next) => {
        if (!next) {
          feedback("press");
          onDone();
        }
      }}
      title={
        inCellar
          ? added === 0
            ? "Already added"
            : `+${added} ${added > 1 ? containers : container}`
          : known
            ? "Saved, not in a cellar"
            : "Added to the catalog"
      }
      description={
        inCellar
          ? `${itemName ?? `Your ${several ? containers : container}`} ${several && itemName === undefined ? "are" : "is"} in ${cellarName}${added === 0 ? " already. Nothing more was added" : ""}.${owned > 1 ? ` You ${added === 0 ? "" : "now "}have ${owned}.` : ""}`
          : `${itemName ?? "Your item"} is ready to rate, rank and share.`
      }
      footer={
        <div className="flex flex-col gap-2">
          <Button onClick={onSnapAnother}>
            {photographed ? <Camera aria-hidden /> : <Add aria-hidden />}
            {photographed ? "Snap another" : "Add something else"}
          </Button>
          <Button variant="secondary" onClick={onDone}>
            {inCellar ? `View ${container}` : "View item"}
          </Button>
          {onUndo !== undefined && (
            <Button variant="quiet-muted" onClick={onUndo}>
              Undo
            </Button>
          )}
        </div>
      }
    >
      <div className="flex items-center gap-4 pb-2">
        <div className="relative size-20 shrink-0 overflow-hidden rounded-lg bg-raised">
          {photo === undefined ? (
            <span className="flex size-full items-center justify-center">
              <TypeGlyph type={itemType} className="size-8" />
            </span>
          ) : (
            // biome-ignore lint/performance/noImgElement: the capture (a data URL) or its presigned file URL; nothing for /_next/image to optimise.
            <img src={photo} alt="" className="size-full object-cover" />
          )}
          <span
            aria-hidden
            className="zoom-in-50 fade-in-0 absolute right-1 bottom-1 flex size-6 animate-in items-center justify-center rounded-full bg-card text-act-ink shadow-pop duration-(--ca-dur-long) ease-enter motion-reduce:animate-none"
          >
            <Success className="size-5" />
          </span>
        </div>
        <p className="t-body text-ink-2">
          {inCellar
            ? "Rate it when you open it — it'll be waiting in your cellar."
            : `Add it to a cellar from its page whenever you buy a ${container}.`}
        </p>
      </div>
      {imageError !== undefined && (
        <Alert className="mb-2">
          <Warning aria-hidden />
          <AlertDescription className="text-ink">
            <p>The photo was not saved: {imageError}</p>
          </AlertDescription>
        </Alert>
      )}
    </BottomSheet>
  );
}
