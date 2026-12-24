"use client";

import { Warning } from "@/components/app/icons";
import { Button } from "@/components/ui/button";
import { Progress } from "@/components/ui/progress";
import { Spinner } from "@/components/ui/spinner";
import { cn } from "@/lib/utils";
import {
  type BatchView,
  batchProgress,
  batchState,
  canResumeBatch,
  failedWords,
  hasBatchWords,
  progressWords,
  resumeWords,
} from "./batch-words";

/** What was pressed and has no answer yet: its button spins, all wait. */
export type BatchBusy = "stop" | "undo" | "resume" | null;

/** The bar of a running batch, ink on the surface's next tone. */
export function BatchBar({
  batch,
  className,
}: {
  batch: BatchView;
  className?: string;
}) {
  return (
    <Progress
      aria-label={progressWords(batch)}
      value={batchProgress(batch).percent}
      className={cn(
        "h-1 bg-raised [&>[data-slot=progress-indicator]]:bg-ink",
        className,
      )}
    />
  );
}

export type BatchProgressProps = {
  batch: BatchView;
  /** "26 of 57", where a header already says what is moving (Select's bar). */
  short?: boolean;
  busy?: BatchBusy;
  onStop?: () => void;
  onResume?: () => void;
  className?: string;
};

/**
 * Select's bar while a batch runs, and when some didn't go (Select-phone
 * `moving`, `part-failed`): "26 of 57" over a bar with Stop, or "3 didn’t
 * move" with Try again. Draws nothing in any other state. It has no surface
 * of its own.
 */
export function BatchProgress({
  batch,
  short = false,
  busy = null,
  onStop,
  onResume,
  className,
}: BatchProgressProps) {
  const state = batchState(batch);
  if (!hasBatchWords(batch)) return null;
  if (state === "running" || state === "undoing") {
    return (
      <div
        data-slot="batch-progress"
        className={cn("flex min-h-11 items-center gap-2", className)}
      >
        <div className="flex min-w-0 flex-1 flex-col gap-2">
          <span className="t-head tabular text-ink">
            {progressWords(batch, short)}
          </span>
          <BatchBar batch={batch} className={short ? "bg-sel" : undefined} />
        </div>
        {state === "running" && onStop && (
          <Button
            variant="outline"
            disabled={busy !== null}
            aria-busy={busy === "stop" || undefined}
            onClick={onStop}
          >
            {busy === "stop" && <Spinner aria-hidden />}
            Stop
          </Button>
        )}
      </div>
    );
  }
  const failed = state === "failed" ? failedWords(batch) : null;
  if (failed === null) return null;
  return (
    <div
      role="status"
      data-slot="batch-progress"
      className={cn("flex min-h-11 items-center gap-2", className)}
    >
      <Warning aria-hidden className="size-6 shrink-0 text-danger" />
      <span className="t-head tabular min-w-0 flex-1 text-ink">{failed}</span>
      {onResume && canResumeBatch(batch) && (
        <Button
          disabled={busy !== null}
          aria-busy={busy === "resume" || undefined}
          onClick={onResume}
        >
          {busy === "resume" && <Spinner aria-hidden />}
          {resumeWords(batch)}
        </Button>
      )}
    </div>
  );
}
