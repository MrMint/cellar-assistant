"use client";

import type { ReactNode } from "react";
import { IconButton } from "@/components/app/IconButton";
import { Cellar, ChevronRight, Close, ErrorIcon } from "@/components/app/icons";
import { Link } from "@/components/app/Link";
import { formatCount } from "@/components/cellar/list/model";
import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/ui/spinner";
import { cn } from "@/lib/utils";
import { BatchBar, type BatchBusy } from "./BatchProgress";
import {
  alreadyWords,
  type BatchView,
  batchState,
  canResumeBatch,
  canUndoBatch,
  failedWords,
  hasBatchWords,
  keepsGoingWords,
  panelTitle,
  resumeWords,
  undoGaveUp,
  undoName,
} from "./batch-words";
import { useViewerNow } from "./useViewerNow";

export type BatchPanelProps = {
  batch: BatchView;
  /** The drinks' photos (`BatchPhotos`), decorative. */
  photos?: ReactNode;
  /** The person left and came back: it says when it started. */
  returned?: boolean;
  now?: Date;
  busy?: BatchBusy;
  /** What a press of Stop, Undo or Try again came back with. */
  problem?: string | null;
  onStop?: () => void;
  onUndo?: () => void;
  onResume?: () => void;
  /** What it couldn't put in, by name (R-404). */
  refused?: ReactNode;
  /** LB26: ✕ puts away one that was stopped before the last one. */
  onDismiss?: () => void;
  /** Done: each cellar's line opens it. */
  cellarHref?: (cellarId: string) => string;
  /** One more button after Undo once it is done (the import's Done). */
  action?: ReactNode;
  /** `false` where a sheet is already the surface. */
  surface?: boolean;
  className?: string;
};

/** The panel's photos, six to a row; `more` is the "+166" in the last. */
export function BatchPhotos({
  children,
  more = 0,
}: {
  /** At most six, or five with `more`; each fills its cell. */
  children: ReactNode;
  more?: number;
}) {
  return (
    <div
      aria-hidden
      data-slot="batch-photos"
      className="grid grid-cols-6 gap-1 *:h-13 *:min-w-0 *:overflow-hidden *:rounded-sm *:bg-raised"
    >
      {children}
      {more > 0 && (
        <span className="t-cap tabular flex items-center justify-center text-ink-2">
          +{formatCount(more)}
        </span>
      )}
    </div>
  );
}

const WRAPS = "h-auto min-h-11 max-w-full whitespace-normal py-2";
/**
 * A button that fills its row. At large text it keeps its words' width, so two
 * that don't fit side by side go one under the other, and words longer than
 * the panel wrap inside.
 */
export const FILLS_ROW = cn(WRAPS, "min-w-fit flex-1 px-2");

/**
 * The panel of a batch that puts drinks in (Finish-many `adding`, `back`,
 * `stopped`, `part-failed`, `done`; the import's three): it is the progress,
 * the failure and the Undo. An undone batch has no panel: `BatchLine` says it.
 */
export function BatchPanel({
  batch,
  photos,
  returned = false,
  now,
  busy = null,
  problem = null,
  onStop,
  onUndo,
  onResume,
  refused,
  onDismiss,
  cellarHref,
  action,
  surface = true,
  className,
}: BatchPanelProps) {
  const { at, local } = useViewerNow(now);
  const state = batchState(batch);
  if (state === "undone" || !hasBatchWords(batch)) return null;
  const moving = state === "running" || state === "undoing";
  const failed = failedWords(batch);
  const wrong = problem ?? (failed === null ? null : `${failed}.`);
  const resume = onResume && canResumeBatch(batch);
  // Going on with an undo that gave up is that same Undo.
  const undo =
    onUndo && canUndoBatch(batch, at) && !(resume && undoGaveUp(batch));
  // Some were in already, by another device: nothing went wrong.
  const already =
    state === "done" && batch.bottlesDone > 0 ? alreadyWords(batch) : null;
  const where =
    state === "done" ? batch.cellars.filter((each) => each.bottles > 0) : [];

  return (
    <section
      aria-label={onDismiss ? "Earlier batch" : "Last batch"}
      data-slot="batch-panel"
      data-state={state}
      className={cn(
        "flex flex-col gap-3",
        surface && "rounded-md bg-card p-4",
        className,
      )}
    >
      {photos}
      <div className="flex flex-col gap-2">
        {/* Counting every two seconds is not read out; how it ends is. */}
        <div
          role="status"
          aria-live={moving ? "off" : "polite"}
          className="flex flex-col gap-2"
        >
          <div className="flex items-start gap-2">
            <h2 className="t-screen tabular min-w-0 flex-1 wrap-break-word text-ink">
              {panelTitle(batch)}
            </h2>
            {onDismiss && !moving && (
              <IconButton
                aria-label="Close"
                className="-mt-2 -mr-2"
                onClick={onDismiss}
              >
                <Close aria-hidden />
              </IconButton>
            )}
          </div>
          {already !== null && (
            <p className="t-cap tabular text-ink-2">{already}</p>
          )}
          {moving && (
            <p className="t-cap tabular text-ink-2">
              {keepsGoingWords(batch, returned, local)}
            </p>
          )}
          {wrong !== null && (
            <p className="t-cap tabular flex items-center gap-2 text-danger">
              <ErrorIcon aria-hidden className="size-4 shrink-0" />
              {wrong}
            </p>
          )}
        </div>
        {(moving || state === "stopped") && <BatchBar batch={batch} />}
      </div>
      {refused}
      {where.length > 0 && (
        <ul className="flex flex-col divide-y divide-hair">
          {where.map(({ cellar, bottles }) => (
            <li key={cellar?.id ?? `deleted-${bottles}`}>
              <CellarLine
                name={cellar?.name ?? "A deleted cellar"}
                bottles={bottles}
                href={cellar === null ? undefined : cellarHref?.(cellar.id)}
              />
            </li>
          ))}
        </ul>
      )}
      <div className="flex flex-wrap items-center gap-2 empty:hidden">
        {state === "running" && onStop && (
          <Button
            variant="outline"
            className={FILLS_ROW}
            disabled={busy !== null}
            aria-busy={busy === "stop" || undefined}
            onClick={onStop}
          >
            {busy === "stop" && <Spinner aria-hidden />}
            Stop
          </Button>
        )}
        {undo && (
          <Button
            variant="outline"
            className={resume ? WRAPS : FILLS_ROW}
            aria-label={undoName(batch)}
            disabled={busy !== null}
            aria-busy={busy === "undo" || undefined}
            onClick={onUndo}
          >
            {busy === "undo" && <Spinner aria-hidden />}
            Undo
          </Button>
        )}
        {resume && (
          <Button
            className={FILLS_ROW}
            disabled={busy !== null}
            aria-busy={busy === "resume" || undefined}
            onClick={onResume}
          >
            {busy === "resume" && <Spinner aria-hidden />}
            {resumeWords(batch)}
          </Button>
        )}
        {state === "done" && action}
      </div>
    </section>
  );
}

function CellarLine({
  name,
  bottles,
  href,
}: {
  name: string;
  bottles: number;
  href: string | undefined;
}) {
  const line = "flex min-h-11 w-full items-center gap-3";
  const inside = (
    <>
      <Cellar aria-hidden className="size-5 shrink-0 text-ink-3" />
      <span className="t-body line-clamp-2 min-w-0 flex-1 text-ink">
        {name}
      </span>
      <span className="t-body tabular shrink-0 text-ink-2">
        {formatCount(bottles)} {bottles === 1 ? "bottle" : "bottles"}
      </span>
    </>
  );
  return href === undefined ? (
    <div className={line}>{inside}</div>
  ) : (
    <Link href={href} underline="none" className={cn(line, "active:bg-raised")}>
      {inside}
      <ChevronRight aria-hidden className="size-4 shrink-0 text-ink-3" />
    </Link>
  );
}
