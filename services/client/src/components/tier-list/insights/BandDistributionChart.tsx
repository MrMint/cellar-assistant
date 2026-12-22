"use client";

/**
 * Shape (LST-21, the boards' Insights hero): one horizontal bar per band,
 * best first, the band's full name at the left, its bar in the band's colour
 * scaled to the fullest band, and the count at the right. Unrated shows only
 * when something sits in it.
 *
 * A bar is a door only where the page gives one (`onShowBand`: Rankings
 * showing only that band); without it the rows are plain text, so a tap
 * never does something unexpected.
 */

import { BAND_FILL, type Band } from "@/components/app/parts/Rank";
import { feedback } from "@/lib/feedback";
import { cn } from "@/lib/utils";
import { BAND_LABELS } from "../constants";
import type { BandCount } from "./insights-facts";

const ROW =
  "grid min-h-11 w-full grid-cols-[6.5rem_1fr_2.5rem] items-center gap-3 text-left";

/** "wines" → "wine", "entries" → "entry", for a band of one (V3-26). */
const oneOf = (noun: string): string =>
  noun.replace(/ies$/, "y").replace(/s$/, "");

export function BandDistributionChart({
  rows,
  noun = "entries",
  onShowBand,
}: {
  rows: readonly BandCount[];
  /** "places", "wines": what a bar's name counts, for a reader. */
  noun?: string;
  onShowBand?: (band: number) => void;
}) {
  const max = Math.max(0, ...rows.map((r) => r.count));
  return (
    <ul
      data-slot="shape"
      aria-label="Bands"
      className="m-0 flex list-none flex-col p-0"
    >
      {rows.map((row) => {
        const name = BAND_LABELS[row.band] ?? `Band ${row.band}`;
        const body = (
          <>
            <span className="t-body truncate text-ink-2">{name}</span>
            <span aria-hidden className="flex h-4 items-center">
              {row.count > 0 && (
                <span
                  data-band={row.band}
                  className={cn(
                    "block h-full rounded-xs",
                    row.band === 0 ? "bg-edge-2" : BAND_FILL[row.band as Band],
                  )}
                  style={{ width: `${max > 0 ? (row.count / max) * 100 : 0}%` }}
                />
              )}
            </span>
            <span className="t-body tabular text-right text-ink">
              {row.count}
            </span>
          </>
        );
        return (
          <li key={row.band}>
            {onShowBand === undefined ? (
              <div className={ROW}>{body}</div>
            ) : (
              <button
                type="button"
                aria-label={`${name}: ${row.count} ${row.count === 1 ? oneOf(noun) : noun}. Show them`}
                className={cn(
                  ROW,
                  "rounded-sm outline-none focus-visible:outline-2 focus-visible:outline-solid focus-visible:outline-act-ink active:bg-raised",
                )}
                onClick={() => {
                  feedback("tick");
                  onShowBand(row.band);
                }}
              >
                {body}
              </button>
            )}
          </li>
        );
      })}
    </ul>
  );
}
