"use client";

import { useEffect, useState } from "react";
import { BottomSheet } from "@/components/app/BottomSheet";
import { CountRow } from "@/components/app/CountRow";
import { Success, Warning } from "@/components/app/icons";
import { TypeGlyph } from "@/components/app/TypeChip";
import type { ApiItemType } from "@/components/cellar-api/itemTypes";
import {
  TYPE_A_NUMBER,
  unitCount,
  unitNoun,
} from "@/components/item/add-to-cellar";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/ui/spinner";
import { feedback } from "@/lib/feedback";
import { cn } from "@/lib/utils";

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
  /** H-77: how many bottles this add put in, as the server says. */
  added?: number;
  /**
   * How many were asked for. An earlier try that had landed keeps its own
   * number, so the row opens on this one and offers "Make it 6".
   */
  asked?: number;
  /**
   * Sets how many are in: what is wrong, in words, or null once written.
   * Absent, there is no row (no cellar, or an add with no batch).
   */
  onMakeIt?: (count: number) => Promise<string | null>;
  /** The camera is under it: written or cancelled, the sheet closes. */
  overCamera?: boolean;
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
  /** "View beer", "View item" with no bottle, and closing the sheet. */
  onDone: () => void;
  /** Closing it, when that is not `onDone`. */
  onClose?: () => void;
};

/**
 * What went in, and how many (Capture-Quantity `how-many`, `several`,
 * `form-added`). The title is what is in and changes only after a write; the
 * row under the drink only counts. While the two agree nothing is solid:
 * Undo, View beer and Snap another. While they differ there are two buttons,
 * Cancel and the one that writes ("Make it 6").
 *
 * With no cellar there is nothing to count: the drink's page and the next.
 */
export function SuccessSheet({
  open,
  itemType,
  itemName,
  cellarName,
  known = false,
  owned = 0,
  added = 1,
  asked = added,
  alreadyIn = 0,
  photo,
  imageError,
  onMakeIt,
  overCamera = false,
  onSnapAnother,
  onUndo,
  onDone,
  onClose = onDone,
}: SuccessSheetProps) {
  const inCellar = cellarName !== undefined;
  const [count, setCount] = useState<number | null>(asked);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  // Each opening, and each number written, starts from what is in.
  useEffect(() => {
    if (!open) return;
    setCount(asked);
    setProblem(null);
  }, [open, asked]);

  const counts = inCellar && onMakeIt !== undefined;
  const settled = !counts || count === added;
  // W-21: "Snap another" only after a photo; a typed-in add goes again the
  // same way it came. "Add something else" (CAPTURE-44): "Add another" is one
  // more of this bottle everywhere else.
  const again =
    photo !== undefined || overCamera ? "Snap another" : "Add something else";
  const title = !inCellar
    ? known
      ? "Saved, not in a cellar"
      : "Added to the catalog"
    : added > 0 && alreadyIn >= added
      ? "Already added"
      : // YA-3: those in from before are not said to be added. With the row up
        // it is the row's number.
        `${unitCount(itemType, counts ? added : added - alreadyIn)} added`;
  // YA-3: some were in from before; and there may be more of it there.
  const before =
    alreadyIn > 0
      ? alreadyIn >= added
        ? `${unitCount(itemType, added)} ${added === 1 ? "was" : "were"} in ${cellarName} already. Nothing more was added.`
        : `${alreadyIn} of them ${alreadyIn === 1 ? "was" : "were"} in already.`
      : null;

  const cancel = () => {
    feedback("press");
    setProblem(null);
    setCount(added);
    if (overCamera) onClose();
  };
  const write = async () => {
    if (busy || count === null || onMakeIt === undefined) return;
    setBusy(true);
    setProblem(null);
    const wrong = await onMakeIt(count).catch(
      () => "Couldn’t save. Try again.",
    );
    setBusy(false);
    if (wrong !== null) {
      feedback("refuse");
      setProblem(wrong);
      return;
    }
    feedback("success");
    if (overCamera) onClose();
  };

  return (
    <BottomSheet
      open={open}
      onOpenChange={(next) => {
        if (next || busy) return;
        feedback("press");
        onClose();
      }}
      title={title}
      hideTitle
      footer={
        <div className="flex flex-col gap-1">
          {counts && (
            <CountRow
              value={count}
              onChange={(next) => {
                setProblem(null);
                setCount(next);
              }}
              noun={unitNoun(itemType)}
              busy={busy}
              line={problem}
            />
          )}
          {settled ? (
            <div className="flex gap-2">
              <Button variant="outline" className="flex-1" onClick={onDone}>
                {inCellar
                  ? `View ${unitCount(itemType, 1).slice(2)}`
                  : "View item"}
              </Button>
              <Button
                variant="outline"
                className="flex-1"
                onClick={onSnapAnother}
              >
                {again}
              </Button>
            </div>
          ) : (
            <div className="flex gap-2">
              <Button variant="outline" disabled={busy} onClick={cancel}>
                Cancel
              </Button>
              <Button
                // Taking some out is never solid.
                variant={
                  count !== null && count < added ? "outline" : "default"
                }
                className="tabular flex-1"
                disabled={count === null}
                aria-busy={busy || undefined}
                aria-label={
                  count === null
                    ? undefined
                    : `Make it ${unitCount(itemType, count)}`
                }
                onClick={() => void write()}
              >
                {busy && <Spinner aria-hidden />}
                {count === null ? TYPE_A_NUMBER : `Make it ${count}`}
              </Button>
            </div>
          )}
        </div>
      }
    >
      <div className="flex min-h-11 items-center justify-between gap-2 pb-2">
        <p role="status" className="t-title min-w-0 text-ink">
          {title}
        </p>
        {onUndo !== undefined && (
          <Button
            variant="outline"
            // Its place is kept while counting: nothing moves.
            className={cn("h-11 shrink-0 px-3.5", !settled && "invisible")}
            aria-label={
              inCellar
                ? `Undo, take ${unitCount(itemType, added)} back out`
                : undefined
            }
            onClick={onUndo}
          >
            Undo
          </Button>
        )}
      </div>
      <div className="flex items-center gap-3 pb-3">
        <div className="relative size-19 shrink-0 overflow-hidden rounded-md bg-raised">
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
            className="zoom-in-50 fade-in-0 absolute right-1 bottom-1 flex size-6 animate-in items-center justify-center rounded-full bg-card text-ink duration-(--ca-dur-long) ease-enter motion-reduce:animate-none"
          >
            <Success className="size-5" />
          </span>
        </div>
        <div className="flex min-w-0 flex-1 flex-col gap-0.5">
          <p className="line-clamp-2 text-[16.5px] leading-[22px] text-ink">
            {itemName ?? (inCellar ? "Your drink" : "Your item")}
          </p>
          <p className="t-cap tabular text-ink-2">
            {inCellar
              ? `In ${cellarName}${owned > added ? ` · ${owned} there now` : ""}`
              : "Ready to rate, rank and share. Add it to a cellar from its page."}
          </p>
          {before !== null && <p className="t-cap text-ink-2">{before}</p>}
        </div>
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
