"use client";

import type { ReactNode } from "react";
import { IconButton } from "@/components/app/IconButton";
import { Close } from "@/components/app/icons";
import { SelectSays } from "./SelectPhone";
import type { HeadWords } from "./select-words";

/**
 * The desk's bar while selecting (Cellars-desktop `select`, A392): the
 * phone's head and bar on one line over the toolbar, which goes on working.
 * What an act came to stands under it.
 */
export function SelectBar({
  words,
  onStop,
  children,
  end,
}: {
  words: HeadWords;
  /** Null while an act is under way: Stop is the way out. */
  onStop: (() => void) | null;
  /** The actions, or the act under way. */
  children: ReactNode;
  /** Select all, or Clear. */
  end?: ReactNode;
}) {
  return (
    <div
      role="toolbar"
      aria-label={words.title}
      data-slot="cellar-select-bar"
      className="flex min-h-14 flex-wrap items-center gap-2 rounded-md bg-card py-1.5 pr-3 pl-1.5"
    >
      {onStop !== null && (
        <IconButton aria-label="Stop selecting" onClick={onStop}>
          <Close aria-hidden />
        </IconButton>
      )}
      <div className="mr-2 flex min-w-0 flex-col border-edge border-r pr-4 pl-1">
        <span className="t-head tabular text-ink">{words.title}</span>
        {words.sub !== null && (
          <span className="t-cap tabular text-ink-2">{words.sub}</span>
        )}
      </div>
      <SelectSays words={words} />
      {children}
      {end !== undefined && <span className="ml-auto">{end}</span>}
    </div>
  );
}
