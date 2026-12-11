"use client";

import { AI, ICON_STROKE } from "@/components/app/icons";
import { feedback } from "@/lib/feedback";

/**
 * `Capture-Scan` `to-menu` / `to-recipe`: the router's claim over the
 * picture, with the sparkle and its words (never a colour, never a number),
 * and the correction beside it (`Not a menu?`).
 */
export function RoutedNotice({
  claim,
  correction,
  onCorrect,
}: {
  /** `Looks like a menu`. */
  claim: string;
  /** `Not a menu?`. */
  correction: string;
  onCorrect: () => void;
}) {
  return (
    <div
      data-slot="routed-notice"
      className="keep-dark mx-auto flex w-fit max-w-full items-center gap-2 rounded-lg bg-card/90 py-1 pr-1 pl-3 text-ink"
    >
      <span className="t-cap flex min-w-0 items-center gap-1.5">
        <AI aria-hidden strokeWidth={ICON_STROKE} className="size-4 shrink-0" />
        <span className="truncate">{claim}</span>
      </span>
      <button
        type="button"
        onClick={() => {
          feedback("press");
          onCorrect();
        }}
        className="t-head min-h-11 shrink-0 rounded-md border border-edge-2 px-2.5 text-ink outline-none focus-visible:outline-2 focus-visible:outline-solid focus-visible:outline-act-ink active:opacity-60"
      >
        {correction}
      </button>
    </div>
  );
}
