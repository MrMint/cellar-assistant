"use client";

/**
 * "Your flavor" on `/taste-profile` (decisions build, part J; board Taste):
 * how a person's rated drinks lean, per type, beside the archetype. A strip
 * with one segment per type they rated (the kit's order), then a panel that
 * holds the longest type's height, so switching never moves the page.
 *
 * A person leans, a drink has a level: each row is one bar from a centre
 * tick, never the item page's four cells. A type below the floor keeps its
 * segment, marked with the floor card's dashed cell, and shows the floor card
 * with its own words (`leanPanel`). The AI mark shows only while the selected
 * type shows an estimate; the floor card holds none.
 */
import { type KeyboardEvent, useRef, useState } from "react";
import { AI, ICON_STROKE } from "@/components/app/icons";
import type { ApiItemType } from "@/components/cellar-api/itemTypes";
import { feedback } from "@/lib/feedback";
import { cn } from "@/lib/utils";
import {
  FLAVOUR_LEAN_MIN_ITEMS,
  type LeanPanel,
  leanPanel,
  leanReady,
  leanTypes,
  type TypeLean,
  typeWord,
} from "../flavour-lines";
import { SECTION_HEAD, SECTION_TITLE } from "./ProfileSections";

const PANEL_ID = "your-flavor-panel";

export function YourFlavor({ byType }: { byType: readonly TypeLean[] }) {
  const types = leanTypes(byType);
  const [picked, setPicked] = useState<ApiItemType | null>(null);
  const tabs = useRef<(HTMLButtonElement | null)[]>([]);
  const selected = types.find((t) => t.type === picked) ?? types[0];
  if (selected === undefined) return null;
  const panel = leanPanel(selected);

  const pick = (type: ApiItemType) => {
    if (type === selected.type) return;
    feedback("tick");
    setPicked(type);
  };
  const onKey = (event: KeyboardEvent<HTMLButtonElement>, at: number) => {
    const step =
      event.key === "ArrowRight" ? 1 : event.key === "ArrowLeft" ? -1 : 0;
    if (step === 0) return;
    event.preventDefault();
    const next = (at + step + types.length) % types.length;
    const type = types[next]?.type;
    if (type === undefined) return;
    pick(type);
    tabs.current[next]?.focus();
  };

  return (
    <section
      data-slot="your-flavor"
      aria-labelledby="your-flavor-title"
      className="flex flex-col gap-3"
    >
      <div className={SECTION_HEAD}>
        <h2 id="your-flavor-title" className={SECTION_TITLE}>
          Your flavor
        </h2>
        {panel.kind === "lean" && (
          <span className="t-cap flex items-center gap-1 whitespace-nowrap text-ink-2">
            <AI aria-hidden strokeWidth={ICON_STROKE} className="size-3.5" />
            AI estimate
          </span>
        )}
      </div>
      <div
        role="tablist"
        aria-label="Flavor by type"
        className="flex h-[46px] gap-0.5 rounded-md border border-edge-2 p-px"
      >
        {types.map((lean, at) => {
          const on = lean.type === selected.type;
          const low = !leanReady(lean);
          return (
            <button
              key={lean.type}
              ref={(el) => {
                tabs.current[at] = el;
              }}
              type="button"
              role="tab"
              aria-selected={on}
              aria-controls={PANEL_ID}
              aria-description={low ? "Not enough yet" : undefined}
              tabIndex={on ? 0 : -1}
              onClick={() => pick(lean.type)}
              onKeyDown={(event) => onKey(event, at)}
              className={cn(
                "t-head flex h-11 min-w-0 flex-1 items-center justify-center rounded-xs text-ink-2 outline-none transition-colors duration-(--ca-dur-micro) ease-standard focus-visible:outline-2 focus-visible:outline-solid focus-visible:outline-act-ink focus-visible:-outline-offset-2 active:bg-raised",
                on && "bg-sel text-ink inset-ring inset-ring-ink",
              )}
            >
              <span className="truncate">{typeWord(lean.type)}</span>
              {low && (
                <span
                  aria-hidden
                  data-slot="below-floor"
                  className="ml-1 h-1.5 w-2.5 shrink-0 rounded-[2px] border border-ink-3 border-dashed"
                />
              )}
            </button>
          );
        })}
      </div>
      <Panel panel={panel} />
    </section>
  );
}

function Panel({ panel }: { panel: LeanPanel }) {
  const name = `${typeWord(panel.type)} flavor`;
  if (panel.kind === "floor") {
    return (
      <div
        id={PANEL_ID}
        role="tabpanel"
        aria-label={name}
        data-slot="flavor-floor"
        className="flex min-h-[300px] flex-col items-center justify-center gap-3 rounded-md bg-card px-4 py-6 text-center"
      >
        <span
          role="img"
          aria-label={panel.cellsLabel}
          className="flex w-full gap-1.5"
        >
          {Array.from({ length: FLAVOUR_LEAN_MIN_ITEMS }, (_, k) => (
            <span
              // biome-ignore lint/suspicious/noArrayIndexKey: cells are positions
              key={k}
              data-lit={k < panel.lit || undefined}
              className={cn(
                "h-2.5 flex-1 rounded-[2px]",
                k < panel.lit ? "bg-ink-2" : "border border-dash border-dashed",
              )}
            />
          ))}
        </span>
        {panel.count !== null && (
          <span className="t-cap tabular text-ink-2">{panel.count}</span>
        )}
        <p role="status" className="t-body text-ink">
          {panel.line}
        </p>
      </div>
    );
  }
  return (
    <div
      id={PANEL_ID}
      role="tabpanel"
      aria-label={name}
      data-slot="flavor-lean"
      className="flex min-h-[300px] flex-col rounded-md bg-card px-4 py-3"
    >
      <p
        aria-live="polite"
        className="t-body tabular flex min-h-9 items-center pb-1 text-ink-2"
      >
        {panel.from}
      </p>
      <ul className="m-0 list-none p-0">
        {panel.rows.map((row) => (
          <li
            key={row.axis}
            aria-label={`${row.label}: leans ${row.word.toLowerCase()}`}
            className="grid min-h-8 grid-cols-[96px_100px_minmax(0,1fr)] items-center gap-x-2.5 py-1"
          >
            <span className="t-head font-normal text-ink">{row.label}</span>
            <span aria-hidden className="relative h-3.5">
              <span className="absolute inset-x-0 top-[3px] h-2 rounded-[2px] border border-glyph" />
              <span
                data-slot="lean-fill"
                className="absolute top-[3px] h-2 bg-ink-2"
                style={{ left: `${row.left}%`, width: `${row.width}%` }}
              />
              <span className="absolute top-0 left-[calc(50%-1px)] h-3.5 w-0.5 rounded-[1px] bg-ink" />
            </span>
            <span className="t-cap text-right text-ink-2">{row.word}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}
