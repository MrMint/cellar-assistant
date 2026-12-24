"use client";

import { useReducedMotion } from "motion/react";
import { useLayoutEffect, useRef } from "react";
import { Check } from "@/components/app/icons";
import type { ApiItemType } from "@/components/cellar-api/itemTypes";
import { feedback } from "@/lib/feedback";
import { cn } from "@/lib/utils";
import { type CountNoun, formatCount } from "./model";

const nounFor = (count: number, noun: CountNoun): string =>
  count === 1 ? noun[0] : noun[1];
const counted = (count: number, noun: CountNoun): string =>
  `${formatCount(count)} ${nounFor(count, noun)}`;

/**
 * Open is a switch (All-bottles): a tick box, the word and how many, apart
 * from the kinds and never lit like one. One width, so the kinds do not move
 * as its count changes.
 */
export function OpenSwitch({
  on,
  count,
  noun,
  onChange,
}: {
  on: boolean;
  count: number;
  noun: CountNoun;
  onChange: (on: boolean) => void;
}) {
  return (
    <button
      type="button"
      aria-pressed={on}
      aria-label={`Open, ${counted(count, noun)}`}
      data-slot="cellar-open-switch"
      onClick={() => {
        feedback("toggle");
        onChange(!on);
      }}
      className={cn(
        "flex h-[calc(2.75rem+2px)] min-w-26 shrink-0 items-center gap-1.5 rounded-md border pr-2 pl-2.5 text-ink outline-none transition-colors duration-(--ca-dur-micro) ease-standard focus-visible:outline-2 focus-visible:outline-solid focus-visible:outline-act-ink focus-visible:outline-offset-2 active:bg-raised",
        on ? "border-ink bg-sel" : "border-edge-2",
      )}
    >
      <span
        aria-hidden
        className={cn(
          "flex size-4 shrink-0 items-center justify-center rounded-xs",
          on
            ? "bg-primary text-primary-foreground"
            : "ring-[1.5px] ring-ink-3 ring-inset",
        )}
      >
        {on && <Check className="size-3 stroke-[3]" />}
      </span>
      <span className="t-head">Open</span>
      <span className="t-cap tabular text-ink-2">{formatCount(count)}</span>
    </button>
  );
}

const cellClass =
  "flex h-11 min-w-[max(3rem,calc((100cqw+1rem)/4.6))] shrink-0 flex-col items-center justify-center rounded-segment px-1.5 whitespace-nowrap outline-none transition-colors duration-(--ca-dur-micro) ease-standard focus-visible:outline-2 focus-visible:outline-solid focus-visible:outline-act-ink focus-visible:-outline-offset-2 active:bg-raised md:min-w-14.5";

/**
 * The kinds of a list (All-bottles): All, then every kind it holds, each in
 * its own place at 0 too, in quieter ink. On a phone the strip runs off the
 * screen's edge with four and a half in view, and the chosen one is brought
 * into view. A tap on the chosen kind clears it.
 */
export function KindStrip({
  all,
  kinds,
  value,
  noun,
  onChange,
}: {
  all: number;
  kinds: readonly { value: ApiItemType; label: string; count: number }[];
  value: ApiItemType | null;
  noun: CountNoun;
  onChange: (kind: ApiItemType | null) => void;
}) {
  const strip = useRef<HTMLDivElement | null>(null);
  const reduced = useReducedMotion();
  const settled = useRef(false);
  // biome-ignore lint/correctness/useExhaustiveDependencies: when the choice changes
  useLayoutEffect(() => {
    const first = !settled.current;
    settled.current = true;
    const box = strip.current;
    const cell = box?.querySelector<HTMLElement>('[aria-pressed="true"]');
    if (box === null || !cell) return;
    // Only sideways: the page itself never moves for it.
    const frame = box.getBoundingClientRect();
    const at = cell.getBoundingClientRect();
    const room = at.width / 2;
    const by =
      at.left < frame.left
        ? at.left - frame.left - room
        : at.right > frame.right
          ? at.right - frame.right + room
          : 0;
    if (by === 0) return;
    box.scrollBy?.({
      left: by,
      behavior: first || reduced ? "auto" : "smooth",
    });
  }, [value]);
  const cell = (
    key: string,
    label: string,
    count: number,
    on: boolean,
    onClick: () => void,
  ) => (
    <button
      key={key}
      type="button"
      aria-pressed={on}
      // WCAG 2.5.3: the words as they are drawn, count first (R-564).
      aria-label={`${formatCount(count)} ${label}, ${nounFor(count, noun)}`}
      data-kind={key}
      data-zero={count === 0 ? "" : undefined}
      onClick={onClick}
      className={cn(
        cellClass,
        on && "bg-sel ring-1 ring-ink ring-inset",
        on && count > 0
          ? "text-ink"
          : count > 0 || on
            ? "text-ink-2"
            : "text-ink-3",
      )}
    >
      <span className={cn("t-head tabular", count > 0 && "text-ink")}>
        {formatCount(count)}
      </span>
      <span className="t-micro">{label}</span>
    </button>
  );
  return (
    // biome-ignore lint/a11y/useSemanticElements: a group of toggle buttons, not a form fieldset.
    <div
      ref={strip}
      role="group"
      aria-label="Kind"
      data-slot="cellar-kinds"
      className="@container -mr-4 min-w-0 flex-1 overflow-x-auto pr-4 [scrollbar-width:none] md:mr-0 md:flex-initial md:pr-0 md:[container-type:normal]"
    >
      <div className="flex w-max rounded-md border border-edge-2">
        {cell("ALL", "All", all, value === null, () => {
          if (value === null) return;
          feedback("tick");
          onChange(null);
        })}
        {kinds.map((kind) =>
          cell(kind.value, kind.label, kind.count, value === kind.value, () => {
            feedback("tick");
            onChange(value === kind.value ? null : kind.value);
          }),
        )}
      </div>
    </div>
  );
}
