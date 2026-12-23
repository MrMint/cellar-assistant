"use client";

import {
  Add,
  AI,
  ChevronUp,
  ErrorIcon,
  Help,
  Offline,
  Place,
  Success,
  Time,
} from "@/components/app/icons";
import { formatKitScore, StarGlyph } from "@/components/app/parts/Stars";
import { TypeGlyph } from "@/components/app/TypeChip";
import { starFractions } from "@/components/common/rating/rating";
import { feedback } from "@/lib/feedback";
import { cn } from "@/lib/utils";
import { Bang } from "../add/camera-glyphs";
import { useNoCamera } from "../add/no-camera";
import { StripOffers } from "./StripOffers";
import {
  addedCount,
  failedHint,
  isToFinish,
  leadLine,
  type StripEntry,
  stripOrder,
  stripSum,
  undoLabel,
} from "./strip";

const LINE_BUTTON =
  "t-head min-h-[44px] shrink-0 rounded-md px-[10px] text-act-ink outline-none focus-visible:outline-2 focus-visible:outline-solid focus-visible:outline-act-ink active:opacity-60 disabled:opacity-40";

export type CaptureStripProps = {
  /** Every photo taken this visit, in the order taken. */
  entries: readonly StripEntry[];
  /** The rail and its sum: the Photos sheet. */
  onOpenPhotos: () => void;
  /** The lead line's `Finish`: that photo's ask sheet. */
  onFinish: (entry: StripEntry) => void;
  /** `Add`, or `Add new`: the one tap that puts it in its cellar. */
  onAddNew: (entry: StripEntry) => void;
  /** The lead line's `Undo`: the last thing done, a bottle or a check-in. */
  onUndo: (entry: StripEntry) => void;
  /** The count button (`1 beer ▾`): that photo's sheet, how many. */
  onHowMany?: (entry: StripEntry) => void;
  /** Check in: its sheet, and any bottles stay. */
  onCheckIn?: (entry: StripEntry) => void;
  /** After a check-in: the sealed bottle it was poured from is open. */
  onOpenIt?: (entry: StripEntry) => void;
  /** `Rate it 4`: the glass's stars become the drink's rating. */
  onRate?: (entry: StripEntry) => void;
};

/**
 * The capture strip (Capture-Camera `.qbar`, ADD-38/39/44/49/56): on the
 * viewfinder's bottom edge from the first photo on. Its lead line names the
 * last result and carries what can be done about it; under it, Check in and
 * Add where the photo has them (`StripOffers`), then one 36 px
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
  onOpenIt,
  onRate,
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
  const offer =
    line.offer === "open" && onOpenIt !== undefined
      ? { word: "Open it", act: onOpenIt }
      : line.offer === "rate" && onRate !== undefined
        ? {
            word: `Rate it ${last.checkIn?.rating?.score ?? ""}`.trim(),
            act: onRate,
          }
        : null;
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
      className="flex flex-col gap-[4px] overflow-hidden rounded-lg bg-card px-[12px] py-[8px] text-ink shadow-pop"
    >
      <div
        role="status"
        // Two buttons at 200% text go under the name, not over it.
        className="flex min-h-[44px] flex-wrap items-center justify-end gap-x-[8px] gap-y-[4px]"
      >
        <button
          type="button"
          onClick={() => {
            feedback("press");
            openBody();
          }}
          className="flex min-h-[44px] min-w-[112px] flex-1 items-center gap-[10px] text-left text-ink outline-none focus-visible:outline-2 focus-visible:outline-solid focus-visible:outline-act-ink active:opacity-60"
        >
          <span
            aria-hidden
            className={cn(
              "flex shrink-0 [&_svg]:size-5",
              failed ? "text-danger" : "text-ink-2",
            )}
          >
            {/* FI1-4: the board's lead marks (Capture-Camera `LEAD`). */}
            {last.checkIn?.placed === true && last.checkIn.under !== true ? (
              <Place />
            ) : last.status === "added" || last.status === "checked" ? (
              <Success />
            ) : failed ? (
              <ErrorIcon />
            ) : last.status === "reading" || last.status === "routing" ? (
              <AI />
            ) : last.status === "waiting" ? (
              <Offline />
            ) : last.status === "new" ? (
              <Add />
            ) : last.status === "answer" && last.itemType !== undefined ? (
              <TypeGlyph type={last.itemType} />
            ) : (
              <Help />
            )}
          </span>
          <span className="flex min-w-0 flex-1 flex-col gap-px">
            <span
              data-slot="strip-name"
              className={cn(
                "text-[16.5px] leading-[22px]",
                asks || failed ? "line-clamp-2" : "truncate",
              )}
            >
              {line.name ?? line.status}
            </span>
            {/* R-612: beside two buttons the stars go under the words. */}
            <span className="t-cap flex min-w-0 flex-wrap items-center gap-x-1 text-ink-2">
              {line.fromAi === true && line.name !== null && (
                <AI aria-hidden className="size-3.5 shrink-0" />
              )}
              <span className={failed ? "line-clamp-2" : "truncate"}>
                {line.name === null
                  ? failed
                    ? failedHint(last, noCamera)
                    : null
                  : line.status}
              </span>
              {line.score !== undefined && <GlassStars value={line.score} />}
            </span>
          </span>
        </button>
        {offer !== null && (
          <button
            type="button"
            aria-label={`${offer.word}, ${last.name ?? "this drink"}`}
            disabled={last.busy}
            onClick={() => {
              feedback("press");
              offer.act(last);
            }}
            className={cn("border border-edge-2", LINE_BUTTON)}
          >
            {offer.word}
          </button>
        )}
        {line.action === "undo" || line.action === "finish" ? (
          <button
            type="button"
            aria-label={line.action === "undo" ? undoLabel(last) : undefined}
            aria-busy={last.busy || undefined}
            onClick={() => {
              feedback("press");
              if (line.action === "undo") onUndo(last);
              else onFinish(last);
            }}
            className={cn("border border-edge-2", LINE_BUTTON)}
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
      <StripOffers
        entry={last}
        onAddNew={onAddNew}
        {...(onCheckIn === undefined ? {} : { onCheckIn })}
        {...(onHowMany === undefined ? {} : { onHowMany })}
      />
      {several && (
        <button
          type="button"
          data-slot="strip-rail"
          aria-label={`Your photos, ${sum}`}
          onClick={() => {
            feedback("press");
            onOpenPhotos();
          }}
          className="flex min-h-[44px] flex-wrap items-center justify-end gap-1 outline-none focus-visible:outline-2 focus-visible:outline-solid focus-visible:outline-act-ink active:opacity-60"
        >
          <span
            aria-hidden
            // R-464: two photos always fit; at large text the sum goes under.
            className="flex min-w-[76px] flex-1 basis-0 gap-[4px] overflow-hidden"
          >
            {stripOrder(entries).map((entry) => (
              <StripThumb
                key={entry.id}
                entry={entry}
                className="size-[36px]"
              />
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

/** The stars given to the glass: yours, so gold. Not at 320, nor its zeros. */
function GlassStars({ value }: { value: number }) {
  return (
    <span
      role="img"
      aria-label={`${formatKitScore(value)} stars`}
      data-slot="strip-stars"
      className="hidden shrink-0 gap-0.5 min-[380px]:flex"
    >
      {starFractions(value)
        .filter((fraction) => fraction > 0)
        .map((fraction, i) => (
          <StarGlyph
            // biome-ignore lint/suspicious/noArrayIndexKey: fixed positions.
            key={i}
            fraction={fraction}
            fillClass="text-gold"
            className="size-3.5"
          />
        ))}
    </span>
  );
}

/**
 * One photo on the rail, told by the photo and one centred mark, never by
 * colour alone: an ask, a failed photo, one still reading and one waiting
 * to send (a clock, ADD-53) are dimmed under their mark (failed is blurred
 * too); an added or checked-in photo shows in full.
 */
export function StripThumb({
  entry,
  className,
}: {
  entry: StripEntry;
  className?: string;
}) {
  const dimmed = entry.status !== "added" && entry.status !== "checked";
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
