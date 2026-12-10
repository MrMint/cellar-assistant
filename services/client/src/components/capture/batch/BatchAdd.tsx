"use client";

import { type ClipboardEvent, type ReactNode, useRef } from "react";
import { DropZone } from "@/components/app/DropZone";
import { Button } from "@/components/ui/button";
import { breakpointUp, useMediaQuery } from "@/hooks/useMediaQuery";
import { CaptureRun, PHOTO_ACCEPT, pastedImages } from "./CaptureRun";
import { useCaptures, useStartCaptures } from "./useCaptures";

/** "Drop 6 photos": the lit heading counts the drag. */
export const dropLabel = (count: number): string =>
  `Drop ${count} ${count === 1 ? "photo" : "photos"}`;

/**
 * A cellar's own add page from `md` up (Add-desktop: "on a laptop the webcam
 * can't read a label"): the 560 panel built around the drop zone, then the
 * run in place of it (`add-drag`, `add-run`, `add-which`, `bulk-drop`).
 * Drop, paste (⌘ V) or Choose photos; every photo reads into this cellar.
 */
export function BatchAdd({
  cellarId,
  cellarName,
}: {
  cellarId: string;
  cellarName: string;
}) {
  const { queue } = useCaptures();
  const start = useStartCaptures();
  const picker = useRef<HTMLInputElement>(null);
  const run = queue?.cellarId === cellarId ? queue : null;

  const onPaste = (event: ClipboardEvent) => {
    const files = pastedImages(event.clipboardData);
    if (files.length === 0) return;
    event.preventDefault();
    start(files, cellarId);
  };

  return (
    <section
      aria-labelledby="batch-add-title"
      data-slot="batch-add"
      className="mx-auto my-8 flex max-h-[calc(100dvh-4rem)] w-full max-w-140 flex-col gap-4 rounded-xl bg-popover p-6"
    >
      <h1 id="batch-add-title" className="t-head text-ink">
        {`Add to ${cellarName}`}
      </h1>
      {run !== null ? (
        <CaptureRun queue={run} cellarName={cellarName} />
      ) : (
        <div onPaste={onPaste}>
          <DropZone
            accept={PHOTO_ACCEPT}
            label={dropLabel}
            name="Drop label photos, or choose photos"
            onFiles={(files) => start(files, cellarId)}
          >
            <p className="t-quote text-ink">Drop label photos</p>
            <p className="t-cap text-ink-2">or paste them ⌘ V</p>
            <Button className="mt-2" onClick={() => picker.current?.click()}>
              Choose photos
            </Button>
          </DropZone>
          <input
            ref={picker}
            type="file"
            accept="image/*"
            multiple
            hidden
            onChange={(event) => {
              const files = Array.from(event.target.files ?? []);
              event.target.value = "";
              if (files.length > 0) start(files, cellarId);
            }}
          />
        </div>
      )}
    </section>
  );
}

/**
 * `PinnedCellarCapture`'s switch: the phone camera below `md`, the batch
 * panel from `md` up. A draft being finished (`?draft=`) keeps the form.
 */
export function DesktopBatchAdd({
  cellarId,
  cellarName,
  children,
}: {
  cellarId: string;
  cellarName: string;
  children: ReactNode;
}) {
  const desktop = useMediaQuery(breakpointUp("md"));
  return desktop ? (
    <BatchAdd cellarId={cellarId} cellarName={cellarName} />
  ) : (
    children
  );
}
