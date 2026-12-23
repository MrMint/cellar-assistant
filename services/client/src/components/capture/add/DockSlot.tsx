"use client";

import type { ReactNode } from "react";
import { feedback } from "@/lib/feedback";
import { cn } from "@/lib/utils";

/**
 * One fixed slot of the camera's shoot row (Capture-Camera R8 §5: "every
 * control has a word under its glyph and a fixed place"): a 64 px target,
 * the glyph at 20 over its word. `Photos`, `Type it`, `Paste it`, `Done`
 * and `Send` are all one of these, so nothing in the dock moves between
 * states. `badge` is a count on the glyph (Send's pages), ink on bg.
 */
export function DockSlot({
  glyph,
  word,
  onClick,
  label,
  badge,
  className,
}: {
  glyph: ReactNode;
  word: string;
  onClick: () => void;
  /** The accessible name, where the word alone does not say it. */
  label?: string;
  badge?: number;
  className?: string;
}) {
  return (
    <button
      type="button"
      data-slot="dock-slot"
      aria-label={label}
      onClick={() => {
        feedback("press");
        onClick();
      }}
      className={cn(
        "relative flex min-h-[64px] w-16 max-w-full flex-col items-center justify-center gap-[4px] rounded-md text-ink outline-none transition-transform duration-(--ca-dur-micro) ease-standard focus-visible:outline-2 focus-visible:outline-solid focus-visible:outline-act-ink active:scale-97 active:bg-raised motion-reduce:active:scale-100 [&_svg]:size-5",
        className,
      )}
    >
      <span aria-hidden className="relative">
        {glyph}
        {badge !== undefined && (
          <span className="t-micro tabular absolute -top-2 -right-3 flex h-4.5 min-w-4.5 items-center justify-center rounded-full bg-ink px-1 text-background">
            {badge}
          </span>
        )}
      </span>
      <span className="t-micro">{word}</span>
    </button>
  );
}
