"use client";

/**
 * The Insights tab's computed blocks as the boards draw them (N-33, Tier-list
 * `insights`..`insights-4`, Social-Placing `insights`, `insights-off`,
 * `insights-few`): a 20/24 light heading outside a `card` panel with no edge,
 * the measure printed beside it in ink-2.
 */

import { type ReactNode, useState } from "react";
import { ChevronRight, ICON_STROKE, Leaderboard } from "@/components/app/icons";
import { Link } from "@/components/app/Link";
import {
  BAND_FILL,
  type Band,
  bandName,
  Crown,
} from "@/components/app/parts/Rank";
import { Button } from "@/components/ui/button";
import { feedback } from "@/lib/feedback";
import { cn } from "@/lib/utils";
import type {
  AddedByMonth,
  BandMix,
  GroupRow,
  InsightEntry,
  Standout,
} from "./insights-facts";
import { MIN_INSIGHT_ENTRIES } from "./insights-view";

/** Insights heads (Tier-list board): 20/24 light. */
export const HEAD = "text-[20px] leading-6 font-light";

/** How many rows a block shows before "Show all N". */
const SHOWN = 5;

/** One block: its heading (and measure) above an edgeless card. */
export function Block({
  title,
  measure,
  children,
  bare = false,
}: {
  title: string;
  measure?: string;
  children: ReactNode;
  /** Children draw their own panels (Standouts' tiles). */
  bare?: boolean;
}) {
  return (
    <section className="flex flex-col gap-3">
      <h3 className="m-0 flex flex-wrap items-baseline gap-x-2 text-ink">
        <span className={HEAD}>{title}</span>
        {measure !== undefined && (
          <span className="t-cap text-ink-2">{measure}</span>
        )}
      </h3>
      {bare ? (
        children
      ) : (
        <div className="rounded-md bg-card p-4">{children}</div>
      )}
    </section>
  );
}

/** A group's band mix: one segment per band with any, in its colour. */
export function MixBar({
  mix,
  className,
}: {
  mix: BandMix;
  className?: string;
}) {
  return (
    <span aria-hidden className={cn("flex h-2 w-full gap-0.5", className)}>
      {mix
        .filter((m) => m.count > 0)
        .map((m) => (
          <span
            key={m.band}
            data-band={m.band}
            className={cn("block h-full rounded-[2px]", BAND_FILL[m.band])}
            style={{ flexGrow: m.count, flexBasis: 0 }}
          />
        ))}
    </span>
  );
}

const ENDS: Record<Standout["end"], { words: string; bands: Band[] }> = {
  top: { words: "Top two bands", bands: [5, 4] },
  bottom: { words: "Bottom band", bands: [1] },
};

/** Standouts: up to two tiles, "7 of 12", the group, which end, its mix. */
export function StandoutTiles({
  standouts,
}: {
  standouts: readonly Standout[];
}) {
  return (
    <Block title="Standouts" bare>
      <ul className="m-0 grid list-none grid-cols-2 gap-3 p-0">
        {standouts.map((s) => (
          <li
            key={`${s.end}-${s.facet}-${s.name}`}
            className="flex min-w-0 flex-col gap-1 rounded-md bg-card p-4"
          >
            <p className="m-0 flex items-baseline gap-2 text-ink">
              <span className="tabular text-5xl leading-none font-thin">
                {s.count}
              </span>
              <span className="t-cap tabular text-ink-2">of {s.total}</span>
            </p>
            <p className={cn(HEAD, "m-0 truncate text-ink")}>{s.name}</p>
            <p className="t-cap m-0 flex items-center gap-1 text-ink-2">
              {ENDS[s.end].bands.map((band) => (
                <span
                  key={band}
                  aria-hidden
                  className={cn(
                    "size-2 shrink-0 rounded-full",
                    BAND_FILL[band],
                  )}
                />
              ))}
              <span className="truncate">{ENDS[s.end].words}</span>
            </p>
            <MixBar mix={s.mix} className="mt-2" />
          </li>
        ))}
      </ul>
    </Block>
  );
}

/** "Show all 14": the rest of a block, in place. */
function ShowAll({
  total,
  open,
  onOpen,
}: {
  total: number;
  open: boolean;
  onOpen: () => void;
}) {
  if (open || total <= SHOWN) return null;
  return (
    <Button
      type="button"
      variant="quiet"
      className="t-head -ml-2.5 self-start"
      onClick={() => {
        feedback("press");
        onOpen();
      }}
    >
      Show all {total}
    </Button>
  );
}

/** The 40 × 40 rank tile, "#n" on the band's colour; the crown on the owner's #1. */
function RankTile({
  rank,
  band,
  crown,
}: {
  rank: number;
  band: Band;
  crown: boolean;
}) {
  return (
    <span className="relative shrink-0">
      {crown && (
        <Crown className="-top-3 -translate-x-1/2 absolute left-1/2 size-4" />
      )}
      <span
        data-band={band}
        className={cn(
          "t-head tabular flex size-10 items-center justify-center rounded-sm text-on-band ring-1 ring-band-edge ring-inset",
          BAND_FILL[band],
        )}
      >
        #{rank}
      </span>
    </span>
  );
}

/** Top of each kind: each kind's best entry, its rank tile, kind · city · band. */
export function TopOfEachKind({
  rows,
  isOwner,
}: {
  rows: readonly InsightEntry[];
  isOwner: boolean;
}) {
  const [all, setAll] = useState(false);
  const shown = all ? rows : rows.slice(0, SHOWN);
  return (
    <section className="flex flex-col gap-3">
      <h3 className={cn(HEAD, "m-0 text-ink")}>Top of each kind</h3>
      <ul className="m-0 flex list-none flex-col rounded-md bg-card p-0">
        {shown.map((row) => {
          const band = row.band as Band;
          const meta = [row.kind, row.city, bandName(band)]
            .filter((part) => part !== null && part !== "")
            .join(" · ");
          return (
            <li
              key={row.id}
              className="relative flex min-h-16 items-center gap-4 px-4 py-3 [&+li]:before:absolute [&+li]:before:top-0 [&+li]:before:right-0 [&+li]:before:left-[4.5rem] [&+li]:before:h-px [&+li]:before:bg-edge"
            >
              <RankTile
                rank={row.rank ?? 0}
                band={band}
                crown={isOwner && row.rank === 1}
              />
              <span className="flex min-w-0 flex-1 flex-col">
                {row.href === null ? (
                  <span className="t-body truncate text-ink">{row.name}</span>
                ) : (
                  <Link
                    href={row.href}
                    overlay
                    underline="none"
                    className="t-body truncate text-ink outline-none focus-visible:outline-2 focus-visible:outline-solid focus-visible:outline-act-ink"
                  >
                    {row.name}
                  </Link>
                )}
                <span className="t-cap truncate text-ink-2">{meta}</span>
              </span>
              {row.href !== null && (
                <ChevronRight
                  aria-hidden
                  strokeWidth={ICON_STROKE}
                  className="size-5 shrink-0 text-ink-3"
                />
              )}
            </li>
          );
        })}
      </ul>
      <ShowAll total={rows.length} open={all} onOpen={() => setAll(true)} />
    </section>
  );
}

/** Kinds (or Cities) you rank highest: name, band mix, "58%" over "7 of 12". */
export function GroupRows({
  title,
  measure,
  rows,
}: {
  title: string;
  measure: string;
  rows: readonly GroupRow[];
}) {
  const [all, setAll] = useState(false);
  const shown = all ? rows : rows.slice(0, SHOWN);
  return (
    <Block title={title} measure={measure}>
      <ul className="m-0 flex list-none flex-col gap-2 p-0">
        {shown.map((row) => (
          <li
            key={row.name}
            className="grid min-h-11 grid-cols-[minmax(0,7.5rem)_1fr_auto] items-center gap-4"
          >
            <span className="t-body truncate text-ink">{row.name}</span>
            <MixBar mix={row.mix} />
            <span className="flex flex-col items-end">
              <span className="t-body tabular text-ink">{row.percent}%</span>
              <span className="t-cap tabular text-ink-2">
                {row.top} of {row.total}
              </span>
            </span>
          </li>
        ))}
      </ul>
      <ShowAll total={rows.length} open={all} onOpen={() => setAll(true)} />
    </Block>
  );
}

/** Added by month: twelve bars, every other month named, the peak in ink. */
export function AddedByMonthChart({ added }: { added: AddedByMonth }) {
  const max = Math.max(1, ...added.months.map((m) => m.count));
  return (
    <Block title="Added by month" measure={added.range}>
      <ol className="m-0 flex h-[136px] list-none items-end gap-1 p-0">
        {added.months.map((month, i) => (
          <li
            // biome-ignore lint/suspicious/noArrayIndexKey: twelve fixed slots, in order
            key={i}
            className="flex h-full min-w-0 flex-1 flex-col items-center justify-end gap-1"
          >
            <span className="t-micro tabular text-ink-2">
              {month.count > 0 ? month.count : ""}
            </span>
            <span
              aria-hidden
              className={cn(
                "block w-full rounded-t-xs",
                i === added.peak ? "bg-ink" : "bg-ink-3",
              )}
              style={{ height: `${(month.count / max) * 88}px` }}
            />
            <span className="t-micro text-ink-2">
              {i % 2 === 0 ? month.label : " "}
            </span>
          </li>
        ))}
      </ol>
    </Block>
  );
}

/** The door to the taste profile, last on the tab. */
export function TasteProfileRow() {
  return (
    <Link
      href="/taste-profile"
      underline="none"
      className="flex min-h-14 items-center gap-4 rounded-md px-1 text-ink outline-none focus-visible:outline-2 focus-visible:outline-solid focus-visible:outline-act-ink active:bg-raised"
    >
      <Leaderboard
        aria-hidden
        strokeWidth={ICON_STROKE}
        className="size-6 shrink-0 text-act-ink"
      />
      <span className="t-body flex-1">Your taste profile</span>
      <ChevronRight
        aria-hidden
        strokeWidth={ICON_STROKE}
        className="size-5 shrink-0 text-ink-3"
      />
    </Link>
  );
}

/**
 * LST-32 / LST-94: too few entries. On the page (the phone's Insights tab):
 * the disc, "Insights start at 3 places", a three-step meter of how far there
 * is to go, and the outlined add where the page offers it (FR-20 / F-174: the
 * page's teal belongs to its own primary). In the desktop column (F-217,
 * Lists-desktop `empty`): the board's card, its title, a three-step progress
 * bar and "1 of 3", with no glyph and no second add (the list beside it has
 * one). No charts, and no sentence explaining why (the meter does).
 */
export function InsightsEmpty({
  count,
  noun,
  add,
  layout = "page",
}: {
  count: number;
  noun: string;
  add: { label: string; onAdd: () => void } | null;
  layout?: "page" | "column";
}) {
  const reached = Math.min(count, MIN_INSIGHT_ENTRIES);
  const steps = Array.from({ length: MIN_INSIGHT_ENTRIES }, (_, i) => (
    <span
      // biome-ignore lint/suspicious/noArrayIndexKey: the meter's fixed steps
      key={i}
      className={cn(
        "block h-1.5 rounded-full",
        layout === "column" ? "flex-1" : "w-9",
        i < count ? "bg-ink" : "bg-edge",
      )}
    />
  ));
  if (layout === "column") {
    return (
      <div
        data-slot="insights-empty"
        className="flex flex-col gap-3 rounded-lg bg-card p-4"
      >
        <p className={cn(HEAD, "m-0 text-ink")}>
          Insights start at {MIN_INSIGHT_ENTRIES} {noun}
        </p>
        <div
          role="progressbar"
          aria-label={`Insights start at ${MIN_INSIGHT_ENTRIES} ${noun}`}
          aria-valuemin={0}
          aria-valuemax={MIN_INSIGHT_ENTRIES}
          aria-valuenow={reached}
          aria-valuetext={`${reached} of ${MIN_INSIGHT_ENTRIES} ${noun}`}
          data-slot="meter"
          className="flex gap-1"
        >
          {steps}
        </div>
        <p aria-hidden className="t-cap m-0 text-ink-2 tabular">
          {reached} of {MIN_INSIGHT_ENTRIES}
        </p>
      </div>
    );
  }
  return (
    <div
      data-slot="insights-empty"
      className="flex flex-col items-center gap-3 pt-16 pb-8 text-center"
    >
      <span
        aria-hidden
        className="mb-3 flex size-24 items-center justify-center rounded-full bg-card"
      >
        <Leaderboard strokeWidth={ICON_STROKE} className="size-10 text-glyph" />
      </span>
      <p className={cn(HEAD, "m-0 text-ink")}>
        Insights start at {MIN_INSIGHT_ENTRIES} {noun}
      </p>
      <p className="sr-only">
        {reached} of {MIN_INSIGHT_ENTRIES} {noun}
      </p>
      <div aria-hidden data-slot="meter" className="flex gap-1">
        {steps}
      </div>
      {add !== null && (
        <Button
          type="button"
          variant="outline"
          className="mt-1"
          onClick={add.onAdd}
        >
          {add.label}
        </Button>
      )}
    </div>
  );
}
