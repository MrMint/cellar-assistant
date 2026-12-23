"use client";

import { type ReactNode, useEffect, useRef, useState } from "react";
import { IconButton } from "@/components/app/IconButton";
import { Close } from "@/components/app/icons";
import { BOTTOM_BAR_ATTRIBUTE } from "@/components/app/toastLayer";
import { BatchProgress } from "@/components/batch/BatchProgress";
import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/ui/spinner";
import { feedback } from "@/lib/feedback";
import { cn } from "@/lib/utils";
import { formatCount } from "./model";
import { TryAgain } from "./SelectResult";
import type { HeadWords } from "./select-words";
import { actCount, type SelectActs } from "./useSelectActs";

/** "Select all 69", or "Clear" once all of them are. */
export function AllButton({
  all,
  total,
  count,
  disabled,
  busy = false,
  onAll,
  onClear,
  className,
}: {
  all: boolean;
  /** Bottles on show. */
  total: number;
  /** Bottles ticked, on show or not: with none on show Clear drops them. */
  count: number;
  disabled: boolean;
  busy?: boolean;
  onAll: () => void;
  onClear: () => void;
  className?: string;
}) {
  const clears = all || (total === 0 && count > 0);
  return (
    <Button
      variant="outline"
      disabled={disabled || busy || (!clears && total === 0)}
      aria-busy={busy || undefined}
      data-slot={clears ? "cellar-select-clear" : "cellar-select-all"}
      className={cn("tabular", className)}
      onClick={() => {
        feedback("tick");
        if (clears) onClear();
        else onAll();
      }}
    >
      {busy && <Spinner aria-hidden />}
      {clears ? "Clear" : `Select all ${formatCount(total)}`}
    </Button>
  );
}

/**
 * The phone's head while selecting (Select-phone `none`, `some`, `moving`):
 * it takes the title row's place and stays at the top, smaller once the page
 * has scrolled. What the count hides is said at any height. No ✕ while the bottles move: Stop is the way out.
 */
export function SelectHead({
  words,
  onStop,
  children,
}: {
  words: HeadWords;
  /** Null while an act is under way. */
  onStop: (() => void) | null;
  children?: ReactNode;
}) {
  const mark = useRef<HTMLDivElement | null>(null);
  const title = useRef<HTMLHeadingElement | null>(null);
  const [scrolled, setScrolled] = useState(false);
  useEffect(() => {
    const node = mark.current;
    if (node === null || typeof IntersectionObserver === "undefined") return;
    const observer = new IntersectionObserver(([entry]) =>
      setScrolled(entry !== undefined && !entry.isIntersecting),
    );
    observer.observe(node);
    return () => observer.disconnect();
  }, []);
  // The Select button went with the title row: focus goes to the head.
  useEffect(() => {
    const active = document.activeElement;
    if (active === null || active === document.body)
      title.current?.focus({ preventScroll: true });
  }, []);
  return (
    <>
      <div ref={mark} aria-hidden className="-mb-4 h-px md:hidden" />
      <div
        data-slot="cellar-select-head"
        data-scrolled={scrolled ? "" : undefined}
        className={cn(
          "sticky -top-4 z-20 -mx-4 flex min-h-14 items-center gap-2 bg-background py-1.5 pr-4 pl-1.5 md:hidden",
          scrolled && "shadow-bar",
        )}
      >
        {onStop === null ? (
          <span className="w-1.5" />
        ) : (
          <IconButton aria-label="Stop selecting" onClick={onStop}>
            <Close aria-hidden />
          </IconButton>
        )}
        <div className="min-w-0 flex-1">
          <h1
            ref={title}
            tabIndex={-1}
            className={cn(
              "m-0 text-ink outline-none",
              // The clamp cuts at the last line's box: a line tall enough for the
              // tails of g and y, its height given back by the margins (YB-7).
              "line-clamp-2 pb-0.5",
              scrolled
                ? "-mb-0.5 t-head"
                : "-mt-0.5 -mb-1 t-screen leading-7.5 max-[374px]:t-head",
            )}
          >
            {words.title}
          </h1>
          {words.sub !== null && (!scrolled || words.facts) && (
            <p className="t-cap tabular m-0 text-ink-2">{words.sub}</p>
          )}
        </div>
        {children}
        <SelectSays words={words} />
      </div>
    </>
  );
}

/** The count read out as it changes, whatever is drawn of it. */
export const SelectSays = ({ words }: { words: HeadWords }) => (
  <span role="status" aria-live="polite" className="sr-only">
    {[words.title, words.sub].filter(Boolean).join(", ")}
  </span>
);

/** The act under way or what failed of it, where the buttons were. */
export function SelectWorking({ acts }: { acts: SelectActs }) {
  const { act, own, last, again } = acts;
  if (own !== null) {
    // Other bottles are ticked than the ones that failed: a new act.
    const other = again !== null && !again.same;
    return (
      <div className="flex w-full items-center gap-2">
        <BatchProgress
          batch={own}
          short
          busy={last.busy}
          onStop={() => void last.stop()}
          onResume={other ? undefined : () => void last.resume()}
          className="min-w-0 flex-1"
        />
        {other && <TryAgain acts={acts} />}
      </div>
    );
  }
  if (act?.phase !== "sending") return null;
  return (
    <div className="flex min-h-11 w-full items-center gap-3">
      <Spinner aria-hidden />
      <span className="t-head tabular text-ink">
        0 of {formatCount(actCount(act))}
      </span>
    </div>
  );
}

/**
 * The foot of the phone's list: the result, then Select's bar where the tab
 * bar was. Its numbers are what a tap writes.
 */
export function SelectDock({
  result,
  bar,
}: {
  result: ReactNode;
  /** Null while not selecting: the tab bar is back under the result. */
  bar: ReactNode;
}) {
  return (
    <div
      data-slot="cellar-select-dock"
      {...{ [BOTTOM_BAR_ATTRIBUTE]: "" }}
      className="sticky -bottom-4 z-30 -mx-4 mt-auto -mb-4 md:hidden"
    >
      {result}
      {bar !== null && (
        <div
          role="toolbar"
          aria-label="Selected bottles"
          data-tabbar-away=""
          data-slot="cellar-select-bar"
          className="flex min-h-16 items-center gap-2 border-edge-2 border-t bg-raised px-4 pt-2.5 pb-[calc(0.625rem+env(safe-area-inset-bottom))] shadow-bar-up"
        >
          {bar}
        </div>
      )}
    </div>
  );
}
