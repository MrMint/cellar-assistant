"use client";

import { useId, useState } from "react";
import { BottomSheet } from "@/components/app/BottomSheet";
import { ChevronDown, ChevronRight, ChevronUp } from "@/components/app/icons";
import { Link } from "@/components/app/Link";
import { Button } from "@/components/ui/button";
import { feedback } from "@/lib/feedback";
import { cn } from "@/lib/utils";
import { useNoCamera } from "../add/no-camera";
import { StripThumb } from "./CaptureStrip";
import { SteadyTaps } from "./SteadyTaps";
import { StripOffers } from "./StripOffers";
import {
  addedCount,
  answersInPlace,
  isToFinish,
  leadLine,
  rowAction,
  rowLabel,
  rowLines,
  type StripEntry,
  stripOrder,
  undoLabel,
} from "./strip";

export type PhotosSheetProps = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  entries: readonly StripEntry[];
  /** Drafts from earlier visits still to finish (`2 earlier to finish`). */
  earlier?: number;
  onFinish: (entry: StripEntry) => void;
  /** `Add`, or `Add new`, under the row it opens. */
  onAddNew: (entry: StripEntry) => void;
  onCheckIn?: (entry: StripEntry) => void;
  onUndo: (entry: StripEntry) => void;
  /** An added row: how many it put in, and its drink's page from there. */
  onOpenAdded?: (entry: StripEntry) => void;
  /** `Retake`: the failed photo is dropped and the camera is back. */
  onRetake: (entry: StripEntry) => void;
  /** `Done`: leaves the camera (the strip's Done). */
  onDone: () => void;
};

const ACTION_WORD = {
  finish: "Finish",
  undo: "Undo",
  retake: "Retake",
} as const;

/**
 * The Photos sheet (ADD-50/52/55): `Photos 6`, then a row per photo in the
 * strip's order — photo, name, one status line and at most one action. A
 * drink that waits (`Not saved yet`, `New`) opens its Check in and Add in
 * place, one at a time, the first of them already open. A row that asks is a button that opens its
 * ask (`aria-haspopup="dialog"`, no chevron); an added row opens its sheet
 * (Capture-Quantity `photos`), one with no bottle its item's page. Footer: `2 earlier to finish` (To finish) and `Done`.
 */
export function PhotosSheet({
  open,
  onOpenChange,
  entries,
  earlier = 0,
  onFinish,
  onAddNew,
  onCheckIn,
  onUndo,
  onOpenAdded,
  onRetake,
  onDone,
}: PhotosSheetProps) {
  const ordered = stripOrder(entries);
  // VF-10: with no camera, Retake is another photo from the library.
  const { reason, choosePhoto } = useNoCamera();
  const noCamera = reason !== null;
  const ids = useId();
  // Undefined: nobody chose, so the first that waits is open. Null: closed.
  const [chosen, setChosen] = useState<string | null | undefined>(undefined);
  const waits = ordered.filter(answersInPlace);
  const openId =
    chosen === null
      ? null
      : (waits.find(({ id }) => id === chosen) ?? waits[0])?.id;
  const act = (entry: StripEntry) => {
    const action = rowAction(entry);
    if (action === "finish") onFinish(entry);
    else if (action === "undo") onUndo(entry);
    else if (action === "retake") {
      if (noCamera) choosePhoto();
      onRetake(entry);
    }
  };
  return (
    <BottomSheet
      open={open}
      onOpenChange={onOpenChange}
      title={`Photos ${entries.length}`}
      footer={
        <div className="flex items-center gap-2">
          {earlier > 0 && (
            <Button asChild variant="ghost" className="flex-1">
              <Link href="/to-finish" underline="none">
                {earlier} earlier to finish
              </Link>
            </Button>
          )}
          <Button
            // The answers above are what is wanted here, while any wait.
            variant={entries.some(isToFinish) ? "outline" : "default"}
            className="flex-1"
            onClick={() => {
              onOpenChange(false);
              onDone();
            }}
          >
            Done
          </Button>
        </div>
      }
    >
      <SteadyTaps
        layout={[
          openId ?? "",
          ...ordered.map(({ id, status }) => `${id} ${status}`),
        ].join()}
      >
        <ul
          data-slot="photos-sheet"
          className="mb-2 flex flex-col overflow-hidden"
        >
          {ordered.map((entry, index) => {
            const line = leadLine(entry);
            const { title, status } = rowLines(entry);
            const action = rowAction(entry);
            const asks = action === "finish";
            const inPlace = answersInPlace(entry);
            const shown = inPlace && entry.id === openId;
            const count = addedCount(entry);
            const opens = asks
              ? onFinish
              : count !== null && entry.batchId !== undefined
                ? onOpenAdded
                : undefined;
            const body = (
              <>
                <StripThumb entry={entry} className="size-14" />
                <span
                  className={cn(
                    "flex min-w-0 flex-1 flex-col gap-0.5",
                    entry.status === "failed" && "py-2",
                  )}
                >
                  <span
                    className={cn(
                      "text-[16.5px] leading-[22px] text-ink",
                      // R-473: why it failed is read whole.
                      entry.status === "failed"
                        ? "wrap-break-word"
                        : "truncate",
                    )}
                  >
                    {title}
                  </span>
                  {status !== null && (
                    <span
                      className={cn(
                        "t-cap truncate text-ink-2",
                        entry.status === "answer" && "font-semibold text-ink",
                      )}
                    >
                      {status}
                    </span>
                  )}
                </span>
              </>
            );
            const label = rowLabel(index + 1, ordered.length, entry);
            return (
              <li
                key={entry.id}
                className={cn(
                  // ADD-55: pressed, the row fills raised and its hairlines go.
                  "group flex min-h-16 flex-wrap items-center gap-x-3 active:bg-raised",
                  shown && "pb-3 active:bg-transparent",
                  index > 0 && "border-rule border-t active:border-transparent",
                )}
              >
                {inPlace ? (
                  <button
                    type="button"
                    aria-expanded={shown}
                    aria-controls={`${ids}-${entry.id}`}
                    aria-label={`${label}, ${line.name ?? "no name"}`}
                    onClick={() => {
                      feedback("press");
                      setChosen(shown ? null : entry.id);
                    }}
                    className="flex min-h-16 min-w-0 flex-1 items-center gap-3 text-left outline-none focus-visible:outline-2 focus-visible:outline-solid focus-visible:outline-act-ink"
                  >
                    {body}
                    {shown ? (
                      <ChevronUp aria-hidden className="size-5 text-ink-2" />
                    ) : (
                      <ChevronDown aria-hidden className="size-5 text-ink-2" />
                    )}
                  </button>
                ) : opens !== undefined ? (
                  <button
                    type="button"
                    aria-haspopup="dialog"
                    aria-label={label}
                    onClick={() => {
                      feedback("press");
                      opens(entry);
                    }}
                    className="flex min-h-16 min-w-0 flex-1 items-center gap-3 text-left outline-none focus-visible:outline-2 focus-visible:outline-solid focus-visible:outline-act-ink"
                  >
                    {body}
                  </button>
                ) : entry.status === "added" && entry.href !== undefined ? (
                  <Link
                    href={entry.href}
                    underline="none"
                    aria-label={label}
                    className="flex min-h-16 min-w-0 flex-1 items-center gap-3 outline-none focus-visible:outline-2 focus-visible:outline-solid focus-visible:outline-act-ink"
                  >
                    {body}
                    <ChevronRight aria-hidden className="size-4 text-ink-3" />
                  </Link>
                ) : (
                  <span className="flex min-h-16 min-w-0 flex-1 items-center gap-3">
                    <span className="sr-only">{label}</span>
                    <span aria-hidden className="contents">
                      {body}
                    </span>
                  </span>
                )}
                {inPlace && (
                  <div
                    id={`${ids}-${entry.id}`}
                    hidden={!shown}
                    className="w-full pl-[68px]"
                  >
                    <StripOffers
                      entry={entry}
                      onAddNew={onAddNew}
                      {...(onCheckIn === undefined ? {} : { onCheckIn })}
                    />
                  </div>
                )}
                {action !== null && (
                  <Button
                    variant="outline"
                    aria-busy={entry.busy || undefined}
                    aria-label={
                      action === "undo" ? undoLabel(entry) : undefined
                    }
                    onClick={() => {
                      if (entry.busy) return;
                      feedback("press");
                      act(entry);
                    }}
                    className="h-11 shrink-0 px-3 text-act-ink"
                  >
                    {action === "retake" && noCamera
                      ? "Choose another photo"
                      : ACTION_WORD[action]}
                  </Button>
                )}
              </li>
            );
          })}
        </ul>
      </SteadyTaps>
    </BottomSheet>
  );
}
