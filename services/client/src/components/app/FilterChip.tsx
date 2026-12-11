"use client";

import type { ComponentProps, ReactNode } from "react";
import { feedback } from "@/lib/feedback";
import { cn } from "@/lib/utils";

export type FilterChipProps = Omit<ComponentProps<"button">, "children"> & {
  selected: boolean;
  children: ReactNode;
  /** A leading glyph; the label is always there too. */
  icon?: ReactNode;
  /** Shown after the label, hidden when zero (design §3.7). */
  count?: number;
  /**
   * The label's guess, not yet the person's choice: a dashed boundary (the
   * kit's kind picker in a read-from-the-label form).
   */
  guess?: boolean;
};

/**
 * KIT § 2 "Chips": a toggle button (`aria-pressed`), 44 tall, r8, edge, the
 * label in t-head and its count in t-cap. Off is a 1 px edge-2 outline (3:1;
 * ink-3 on raised, globals.css), on is a sel fill with a 1 px ink outline and
 * ink text, so on is clearly not off (RA-16(1)); a filter is state, not
 * action: never act, never gold. Press .97 and
 * the press sound, down and up.
 *
 * Where the chips pick one value out of a few (a list's kind), pass
 * `role="radio"` and put them in a `FilterChipRadioGroup`: the chip then
 * carries `aria-checked`, as SegmentedControl's segments do, and only the
 * checked one is a tab stop (H5C-lindex-4).
 */
export function FilterChip({
  selected,
  icon,
  count,
  guess = false,
  className,
  children,
  type = "button",
  role,
  tabIndex,
  onPointerDown,
  onPointerUp,
  ...props
}: FilterChipProps) {
  const radio = role === "radio";
  return (
    <button
      type={type}
      role={role}
      // A radio is checked; a toggle is pressed (never both).
      {...(radio ? { "aria-checked": selected } : { "aria-pressed": selected })}
      // A radio group has one tab stop: the checked chip.
      tabIndex={tabIndex ?? (radio ? (selected ? 0 : -1) : undefined)}
      data-slot="filter-chip"
      data-selected={selected ? "" : undefined}
      onPointerDown={(event) => {
        onPointerDown?.(event);
        feedback("press", { phase: "down" });
      }}
      onPointerUp={(event) => {
        onPointerUp?.(event);
        feedback("press", { phase: "up" });
      }}
      className={cn(
        "relative inline-flex h-11 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-md border px-3.5 outline-none transition-[color,background-color,border-color,transform] duration-(--ca-dur-micro) ease-standard focus-visible:outline-2 focus-visible:outline-solid focus-visible:outline-act-ink focus-visible:outline-offset-2 active:scale-97 disabled:opacity-40 motion-reduce:active:scale-100 [&_svg:not([class*='size-'])]:size-4",
        selected
          ? "border-ink bg-sel text-ink"
          : "border-edge-2 text-ink-2 active:bg-raised [@media(hover:hover)]:hover:bg-raised",
        guess && "border-dash border-dashed",
        className,
      )}
      {...props}
    >
      {icon}
      <span className="t-head">{children}</span>
      {count !== undefined && count > 0 && (
        <span
          className={cn(
            "t-cap tabular",
            selected ? "text-ink-2" : "text-ink-3",
          )}
        >
          {count}
        </span>
      )}
    </button>
  );
}

const STEPS: Record<string, "next" | "prev" | "first" | "last"> = {
  ArrowRight: "next",
  ArrowDown: "next",
  ArrowLeft: "prev",
  ArrowUp: "prev",
  Home: "first",
  End: "last",
};

/** Where an arrow, Home or End lands among `count` radios, from `at`. */
const landing = (
  step: "next" | "prev" | "first" | "last",
  at: number,
  count: number,
): number => {
  const last = count - 1;
  if (step === "first") return 0;
  if (step === "last") return last;
  if (step === "next") return at === -1 || at === last ? 0 : at + 1;
  return at <= 0 ? last : at - 1;
};

/**
 * A row of radio chips (`role="radiogroup"`; name it with `aria-label` or
 * `aria-labelledby`). The arrows, Home and End move focus between the
 * enabled chips, wrapping, as SegmentedControl's do; Space or Enter picks
 * the focused one. Moving never picks (no tap takes a surprise action).
 * Keep one chip checked, or give the first `tabIndex={0}`, so the group
 * keeps its tab stop.
 */
export function FilterChipRadioGroup({
  onKeyDown,
  ...props
}: ComponentProps<"div">) {
  return (
    <div
      role="radiogroup"
      data-slot="filter-chip-group"
      onKeyDown={(event) => {
        onKeyDown?.(event);
        const step = STEPS[event.key];
        if (event.defaultPrevented || step === undefined) return;
        const radios = Array.from(
          event.currentTarget.querySelectorAll<HTMLElement>(
            '[role="radio"]:not(:disabled)',
          ),
        );
        if (radios.length === 0) return;
        const at = radios.indexOf(document.activeElement as HTMLElement);
        event.preventDefault();
        radios[landing(step, at, radios.length)]?.focus();
      }}
      {...props}
    />
  );
}
