"use client";

import { IconButton } from "@/components/app/IconButton";
import { Close } from "@/components/app/icons";
import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/ui/spinner";
import { cn } from "@/lib/utils";
import { type BatchBusy, BatchProgress } from "./BatchProgress";
import {
  type BatchView,
  batchState,
  canUndoBatch,
  hasBatchWords,
  isBatchMoving,
  lineWords,
  undoGaveUp,
  undoName,
  wasAllThere,
} from "./batch-words";
import { useViewerNow } from "./useViewerNow";

export type BatchLineProps = {
  batch: BatchView;
  /**
   * `card` stands in a page (To finish, a cellar's list). `bar` stands on
   * Select's bar, edge to edge: that bar holds the progress and what failed
   * (`BatchProgress`), so this one only speaks once something is in.
   */
  look?: "card" | "bar";
  /** The list it stands on: what went to other cellars is named. */
  cellarId?: string;
  now?: Date;
  busy?: BatchBusy;
  onStop?: () => void;
  onUndo?: () => void;
  /** "See them": the bottles an Undo left where they are. */
  onSee?: () => void;
  /** LB2: ✕ puts the line away here; Undo is still offered elsewhere. */
  onDismiss?: () => void;
  className?: string;
};

/**
 * The line a batch leaves on every list it touched, with its Undo
 * (Finish-many `later`, `landed`, `undone`; Select-phone `moved`,
 * `moved-racks`, `undone`), and "Moving 26 of 57" with Stop while it runs.
 */
export function BatchLine({
  batch,
  look = "card",
  cellarId,
  now,
  busy = null,
  onStop,
  onUndo,
  onSee,
  onDismiss,
  className,
}: BatchLineProps) {
  const { at, local } = useViewerNow(now);
  const card = look === "card";
  const surface = cn(
    "min-h-16 py-2 pl-4",
    card
      ? "rounded-md bg-card pr-2"
      : "border-edge-2 border-t bg-raised pr-1.5",
    className,
  );
  if (!hasBatchWords(batch)) return null;
  if (isBatchMoving(batch.status)) {
    return card ? (
      <BatchProgress
        batch={batch}
        busy={busy}
        onStop={onStop}
        className={cn(surface, "gap-3")}
      />
    ) : null;
  }
  // Nothing went in: the bar beside it says so, unless none had to.
  if (
    !card &&
    batch.bottlesDone + batch.bottlesUndone === 0 &&
    !wasAllThere(batch)
  ) {
    return null;
  }
  const { title, sub } = lineWords(batch, {
    now: local,
    cellarId,
    quiet: !card,
  });
  return (
    <section
      aria-label="Last batch"
      data-slot="batch-line"
      className={cn("flex items-center", card ? "gap-3" : "gap-1.5", surface)}
    >
      <div role="status" className="flex min-w-0 flex-1 flex-col gap-px">
        <span className="t-head tabular wrap-break-word text-ink">{title}</span>
        {sub !== null && (
          <span className="t-cap tabular text-ink-2">{sub}</span>
        )}
      </div>
      {/* The bar beside it goes on with an undo that gave up. */}
      {onUndo && canUndoBatch(batch, at) && (card || !undoGaveUp(batch)) && (
        <Button
          variant="outline"
          aria-label={undoName(batch)}
          disabled={busy !== null}
          aria-busy={busy === "undo" || undefined}
          onClick={onUndo}
        >
          {busy === "undo" && <Spinner aria-hidden />}
          Undo
        </Button>
      )}
      {onSee && batchState(batch) === "undone" && batch.bottlesStayed > 0 && (
        <Button variant="outline" onClick={onSee}>
          See them
        </Button>
      )}
      {onDismiss && (
        <IconButton aria-label="Close" onClick={onDismiss}>
          <Close aria-hidden />
        </IconButton>
      )}
    </section>
  );
}
