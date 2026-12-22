"use client";

import { useEffect, useRef, useState } from "react";
import { ResponsiveDialog } from "@/components/app/ResponsiveDialog";
import { type AddEntryCandidate, entryNoun } from "../add-entry";
import { PairwisePlacement } from "../pairwise/PairwisePlacement";
import { takePairReturn } from "./pair-return-focus";

export type PairwiseDialogProps = {
  open: boolean;
  /** Closes the dialog; the page refreshes underneath (the placement does). */
  onClose: () => void;
  /** The list the picks are placed on; every add goes here and nowhere else. */
  tierListId: string;
  /**
   * The picks from Add a place, placed one at a time in this order (Q-47).
   * Each is its own positioned add, so its own edit with its own Undo.
   */
  candidates: readonly AddEntryCandidate[];
  /** A placement's own edit, by `seq` (V3-2). */
  onPlaced?: (seq: number | null) => void;
};

/**
 * DSB-77, Lists-desktop `add-pair`: "Which do you like more?" as a 560
 * dialog. The questions are `PairwisePlacement`'s, with the desktop keys on
 * (Left, Right, = About the same, S Skip). With several picks, Done on one
 * moves to the next; the last closes the dialog.
 */
export function PairwiseDialog({
  open,
  onClose,
  tierListId,
  candidates,
  onPlaced,
}: PairwiseDialogProps) {
  const [index, setIndex] = useState(0);
  const candidate = candidates[index];

  // F-102: the placement reads the list before its band step draws, so the
  // dialog's opening focus finds no control and lands on the dialog (or
  // Close). When the band choices arrive and focus is not already inside
  // the placement, it goes to the first of them. Once per pick.
  const [holder, setHolder] = useState<HTMLDivElement | null>(null);
  const candidateId = candidate?.id;
  useEffect(() => {
    if (!open || holder === null || candidateId === undefined) return;
    const focusBand = (): boolean => {
      const radio = holder.querySelector<HTMLElement>(
        '[role="radiogroup"] [role="radio"]',
      );
      if (radio === null) return false;
      if (!holder.contains(document.activeElement))
        radio.focus({ preventScroll: true });
      return true;
    };
    if (focusBand()) return;
    const observer = new MutationObserver(() => {
      if (focusBand()) observer.disconnect();
    });
    observer.observe(holder, { childList: true, subtree: true });
    return () => observer.disconnect();
  }, [open, holder, candidateId]);

  // F-222 (V2-b-7): on closing (Esc, Close, or the last Done), focus goes
  // back to what opened Add a place, not to `<body>`.
  const wasOpen = useRef(open);
  useEffect(() => {
    if (wasOpen.current && !open) {
      takePairReturn()?.focus({ preventScroll: true });
    }
    wasOpen.current = open;
  }, [open]);

  if (candidate === undefined) return null;
  const many = candidates.length > 1;

  const next = () => {
    if (index + 1 < candidates.length) setIndex(index + 1);
    else {
      setIndex(0);
      onClose();
    }
  };

  return (
    <ResponsiveDialog
      open={open}
      onOpenChange={(value) => {
        if (!value) {
          setIndex(0);
          onClose();
        }
      }}
      title={`Place ${candidate.name}`}
      hideTitle
      className="md:max-w-[560px]"
    >
      {many && (
        <p className="t-cap tabular m-0 mb-3 text-ink-2">
          {candidate.name} · {index + 1} of{" "}
          {entryNoun(candidate.entityType, candidates.length)}
        </p>
      )}
      <div ref={setHolder} className="contents">
        <PairwisePlacement
          // A fresh placement per pick: its board, band and answers start over.
          key={candidate.id}
          tierListId={tierListId}
          candidate={candidate}
          onDone={next}
          onPlaced={onPlaced}
          keys
        />
      </div>
    </ResponsiveDialog>
  );
}
