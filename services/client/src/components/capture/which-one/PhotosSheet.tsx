"use client";

import { BottomSheet } from "@/components/app/BottomSheet";
import { ChevronRight } from "@/components/app/icons";
import { Link } from "@/components/app/Link";
import { Button } from "@/components/ui/button";
import { feedback } from "@/lib/feedback";
import { cn } from "@/lib/utils";
import { useNoCamera } from "../add/no-camera";
import { StripThumb } from "./CaptureStrip";
import {
  addedCount,
  countLine,
  leadLine,
  rowAction,
  rowLabel,
  rowStatus,
  type StripEntry,
  stripOrder,
} from "./strip";

export type PhotosSheetProps = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  entries: readonly StripEntry[];
  /** Drafts from earlier visits still to finish (`2 earlier to finish`). */
  earlier?: number;
  onFinish: (entry: StripEntry) => void;
  onAddNew: (entry: StripEntry) => void;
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
  "add-new": "Add new",
  undo: "Undo",
  retake: "Retake",
} as const;

/**
 * The Photos sheet (ADD-50/52/55): `Photos 6`, one count line, then a row
 * per photo in the strip's order — photo, name, one meta line, one status
 * word and at most one action. A row that asks is a button that opens its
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
  onUndo,
  onOpenAdded,
  onRetake,
  onDone,
}: PhotosSheetProps) {
  const ordered = stripOrder(entries);
  // VF-10: with no camera, Retake is another photo from the library.
  const { reason, choosePhoto } = useNoCamera();
  const noCamera = reason !== null;
  const act = (entry: StripEntry) => {
    const action = rowAction(entry);
    if (action === "finish") onFinish(entry);
    else if (action === "add-new") onAddNew(entry);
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
      description={countLine(entries)}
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
      <ul
        data-slot="photos-sheet"
        className="mb-2 flex flex-col overflow-hidden rounded-lg bg-card"
      >
        {ordered.map((entry, index) => {
          const line = leadLine(entry);
          const action = rowAction(entry);
          const asks = action === "finish";
          const count = addedCount(entry);
          const opens = asks
            ? onFinish
            : count !== null && entry.batchId !== undefined
              ? onOpenAdded
              : undefined;
          const body = (
            <>
              <StripThumb entry={entry} className="size-11" />
              <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                <span className="truncate text-[16.5px] leading-[22px] text-ink">
                  {line.name ?? line.status}
                </span>
                <span className="t-cap truncate text-ink-2">
                  {rowStatus(entry)}
                </span>
              </span>
            </>
          );
          const label = rowLabel(index + 1, ordered.length, entry);
          return (
            <li
              key={entry.id}
              className={cn(
                // ADD-55: pressed, the row fills raised and its hairlines go.
                "group flex min-h-16 items-center gap-3 pr-2 pl-3 active:bg-raised",
                index > 0 && "border-rule border-t active:border-transparent",
              )}
            >
              {opens !== undefined ? (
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
              {action !== null && (
                <Button
                  variant={action === "add-new" ? "outline" : "ghost"}
                  aria-busy={entry.busy || undefined}
                  aria-label={
                    action === "undo" && count !== null
                      ? `Undo, take ${count} back out`
                      : undefined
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
    </BottomSheet>
  );
}
