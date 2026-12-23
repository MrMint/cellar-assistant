"use client";

import {
  Add,
  AI,
  ChevronDown,
  ChevronUp,
  ErrorIcon,
  Help,
  Offline,
  Success,
  Time,
} from "@/components/app/icons";
import { TypeGlyph } from "@/components/app/TypeChip";
import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/ui/spinner";
import { feedback } from "@/lib/feedback";
import { cn } from "@/lib/utils";
import { Bang } from "../add/camera-glyphs";
import { useNoCamera } from "../add/no-camera";
import {
  addedCount,
  FAILED_HINT,
  FAILED_HINT_NO_CAMERA,
  isToFinish,
  leadLine,
  type StripEntry,
  stripOrder,
  stripSum,
} from "./strip";

export type CaptureStripProps = {
  /** Every photo taken this visit, in the order taken. */
  entries: readonly StripEntry[];
  /** The rail and its sum: the Photos sheet. */
  onOpenPhotos: () => void;
  /** The lead line's `Finish`: that photo's ask sheet. */
  onFinish: (entry: StripEntry) => void;
  /** The lead line's `Add new`: the one tap that adds a new thing. */
  onAddNew: (entry: StripEntry) => void;
  /** The lead line's `Undo`: takes that bottle back out. */
  onUndo: (entry: StripEntry) => void;
  /** The count button (`1 beer ▾`): that photo's sheet, how many. */
  onHowMany?: (entry: StripEntry) => void;
  /** Check in, beside the count: its sheet, and the bottles stay. */
  onCheckIn?: (entry: StripEntry) => void;
};

/**
 * The capture strip (Capture-Camera `.qbar`, ADD-38/39/44/49/56): on the
 * viewfinder's bottom edge from the first photo on. Its lead line names the
 * last result and carries that result's one action; under it, one 36 px
 * thumb per photo and one sum, which open the Photos sheet, from the second
 * photo on. A photo that put bottles in says how many on a button that opens
 * its sheet (Capture-Quantity `one`, `added`). There is no
 * toast while the camera is open: the strip says what a toast said.
 */
export function CaptureStrip({
  entries,
  onOpenPhotos,
  onFinish,
  onAddNew,
  onUndo,
  onHowMany,
  onCheckIn,
}: CaptureStripProps) {
  const noCamera = useNoCamera().reason !== null;
  const last = entries.at(-1);
  if (last === undefined) return null;
  const line = leadLine(last);
  const failed = last.status === "failed";
  const asks =
    last.status === "which" ||
    last.status === "what" ||
    last.status === "isthis";
  const sum = stripSum(entries);
  const several = entries.length > 1;
  const count = addedCount(last);
  // The body opens what the line is about: an ask its sheet, one that is in
  // its own, and the Photos sheet once there is a rail.
  const openBody = asks
    ? () => onFinish(last)
    : several || onHowMany === undefined || count === null
      ? onOpenPhotos
      : () => onHowMany(last);

  return (
    <div
      data-slot="capture-strip"
      data-status={last.status}
      className="flex flex-col gap-1 overflow-hidden rounded-lg bg-card px-3 py-2 text-ink shadow-pop"
    >
      <div role="status" className="flex min-h-11 items-center gap-1">
        <button
          type="button"
          onClick={() => {
            feedback("press");
            openBody();
          }}
          className="flex min-h-11 min-w-0 flex-1 items-center gap-2.5 text-left text-ink outline-none focus-visible:outline-2 focus-visible:outline-solid focus-visible:outline-act-ink active:opacity-60"
        >
          <span
            aria-hidden
            className={cn(
              "flex shrink-0 [&_svg]:size-5",
              failed ? "text-danger" : "text-ink-2",
            )}
          >
            {/* FI1-4: the board's lead marks (Capture-Camera `LEAD`). */}
            {last.status === "added" ? (
              <Success />
            ) : failed ? (
              <ErrorIcon />
            ) : last.status === "reading" || last.status === "routing" ? (
              <AI />
            ) : last.status === "waiting" ? (
              <Offline />
            ) : last.status === "new" ? (
              <Add />
            ) : (
              <Help />
            )}
          </span>
          <span className="flex min-w-0 flex-1 flex-col gap-px">
            <span
              data-slot="strip-name"
              className={cn(
                "text-[16.5px] leading-[22px]",
                asks ? "line-clamp-2" : "truncate",
              )}
            >
              {line.name ?? line.status}
            </span>
            <span className="t-cap flex min-w-0 items-center gap-1 text-ink-2">
              {line.fromAi === true && line.name !== null && (
                <AI aria-hidden className="size-3.5 shrink-0" />
              )}
              <span className="truncate">
                {line.name === null
                  ? failed
                    ? noCamera
                      ? FAILED_HINT_NO_CAMERA
                      : FAILED_HINT
                    : null
                  : line.status}
              </span>
            </span>
          </span>
        </button>
        {line.action === "add-new" ? (
          <Button
            variant="outline"
            aria-busy={last.busy || undefined}
            onClick={() => {
              if (last.busy) return;
              onAddNew(last);
            }}
            className="relative h-11 shrink-0 px-3.5"
          >
            {/* ADD-56: the label keeps the button's width; a 16 px spinner
                stands in for it while the add is in flight. */}
            <span className={cn(last.busy && "invisible")}>Add new</span>
            {last.busy && (
              <Spinner aria-hidden className="absolute inset-0 m-auto size-4" />
            )}
          </Button>
        ) : line.action === "undo" || line.action === "finish" ? (
          <button
            type="button"
            aria-label={
              line.action === "undo" && count !== null
                ? `Undo, take ${count} back out`
                : undefined
            }
            aria-busy={last.busy || undefined}
            onClick={() => {
              feedback("press");
              if (line.action === "undo") onUndo(last);
              else onFinish(last);
            }}
            className="t-head min-h-11 shrink-0 rounded-md border border-edge-2 px-2.5 text-act-ink outline-none focus-visible:outline-2 focus-visible:outline-solid focus-visible:outline-act-ink active:opacity-60"
          >
            {line.action === "undo" ? "Undo" : "Finish"}
          </button>
        ) : null}
      </div>
      {last.status === "routing" && (
        // Capture-Scan `routing`: a thin bar while the router has the photo
        // (no number: it shows where the photo went, not how sure).
        <span
          aria-hidden
          data-slot="strip-routing-bar"
          className="block h-0.5 w-full overflow-hidden rounded-full bg-raised"
        >
          <span className="block h-full w-2/5 animate-pulse rounded-full bg-ink-2" />
        </span>
      )}
      {count !== null && (onHowMany ?? onCheckIn) !== undefined && (
        <div data-slot="strip-offers" className="flex gap-2">
          {onCheckIn !== undefined && (
            <Button
              variant="outline"
              className="h-11 flex-1"
              aria-label={`Check in ${last.name ?? "it"}`}
              onClick={() => onCheckIn(last)}
            >
              Check in
            </Button>
          )}
          {onHowMany !== undefined && last.batchId !== undefined && (
            <Button
              variant="outline"
              className="tabular h-11 flex-1"
              aria-haspopup="dialog"
              aria-label={`${count} added. Change how many`}
              disabled={last.busy}
              onClick={() => {
                feedback("press");
                onHowMany(last);
              }}
            >
              {count}
              <ChevronDown aria-hidden />
            </Button>
          )}
        </div>
      )}
      {several && (
        <button
          type="button"
          data-slot="strip-rail"
          aria-label={`Your photos, ${sum}`}
          onClick={() => {
            feedback("press");
            onOpenPhotos();
          }}
          className="flex min-h-11 items-center gap-1 outline-none focus-visible:outline-2 focus-visible:outline-solid focus-visible:outline-act-ink active:opacity-60"
        >
          <span
            aria-hidden
            className="flex min-w-0 flex-1 gap-1 overflow-hidden"
          >
            {stripOrder(entries).map((entry) => (
              <StripThumb key={entry.id} entry={entry} />
            ))}
          </span>
          <span
            data-slot="strip-sum"
            className="t-cap tabular-nums shrink-0 text-ink"
          >
            {sum}
          </span>
          <ChevronUp aria-hidden className="size-5 shrink-0 text-ink-2" />
        </button>
      )}
    </div>
  );
}

/**
 * One photo on the rail, told by the photo and one centred mark, never by
 * colour alone: an ask, a failed photo, one still reading and one waiting
 * to send (a clock, ADD-53) are dimmed under their mark (failed is blurred
 * too); an added photo shows in full.
 */
export function StripThumb({
  entry,
  className,
}: {
  entry: StripEntry;
  className?: string;
}) {
  const dimmed = entry.status !== "added";
  const failed = entry.status === "failed";
  return (
    <span
      data-slot="strip-thumb"
      data-status={entry.status}
      className={cn(
        "relative flex size-9 shrink-0 items-center justify-center overflow-hidden rounded-[4px] bg-raised text-ink-2",
        // A thumb that asks or failed keeps its ring: the ring is the status.
        isToFinish(entry) &&
          (failed
            ? "ring-2 ring-danger ring-inset"
            : "ring-2 ring-ink ring-inset"),
        className,
      )}
    >
      {entry.photo === undefined ? (
        entry.itemType === undefined ? null : (
          <TypeGlyph type={entry.itemType} className="size-5" />
        )
      ) : (
        // biome-ignore lint/performance/noImgElement: the local capture (a data URL).
        <img
          src={entry.photo}
          alt=""
          className={cn(
            "absolute inset-0 size-full object-cover",
            dimmed && "opacity-35",
            failed && "blur-[2px]",
          )}
        />
      )}
      {dimmed && (
        <span
          className={cn(
            "relative flex [&_svg]:size-4",
            failed ? "text-danger" : "text-ink",
          )}
        >
          {/* FI1-4: each thumb marked by its own state (Capture-Camera
              `MARK`): ? asks, + is new, ! failed, a sparkle reads, a
              clock waits. */}
          {failed ? (
            <Bang />
          ) : entry.status === "reading" || entry.status === "routing" ? (
            <AI />
          ) : entry.status === "waiting" ? (
            <Time />
          ) : entry.status === "new" ? (
            <Add />
          ) : (
            <Help />
          )}
        </span>
      )}
    </span>
  );
}
