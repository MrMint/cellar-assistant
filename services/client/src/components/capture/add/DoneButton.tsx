"use client";

import { feedback } from "@/lib/feedback";
import { cn } from "@/lib/utils";

/**
 * The shoot row's `Done` (Capture-Camera `.done`, FI1-4): a plain word in a
 * 64 × 44 button with a 1 px `edge-2` outline (a control keeps its 3:1
 * boundary), not a glyph slot. It appears with the first photo and leaves
 * for where the bottles went.
 */
export function DoneButton({
  onClick,
  label,
  className,
}: {
  onClick: () => void;
  /** The accessible name, where `Done` alone does not say it. */
  label?: string;
  className?: string;
}) {
  return (
    <button
      type="button"
      data-slot="capture-done"
      aria-label={label}
      onClick={() => {
        feedback("press");
        onClick();
      }}
      className={cn(
        "t-head flex h-11 w-16 items-center justify-center rounded-lg border border-edge-2 text-ink outline-none transition-transform duration-(--ca-dur-micro) ease-standard focus-visible:outline-2 focus-visible:outline-solid focus-visible:outline-act-ink active:scale-97 active:bg-raised motion-reduce:active:scale-100",
        className,
      )}
    >
      Done
    </button>
  );
}
