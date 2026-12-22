"use client";

import { useState } from "react";
import { ArrowDown, ArrowUp, ICON_STROKE } from "@/components/app/icons";
import { pressFeedback } from "@/components/app/overlays/press";
import { bandName, RankChip } from "@/components/app/parts/Rank";
import { Timestamp } from "@/components/common/Timestamp";
import { useUnits } from "@/components/user/units";
import { feedback } from "@/lib/feedback";
import { cn } from "@/lib/utils";
import {
  categoryWords,
  closedWords,
  distanceTo,
  distanceWords,
  placeRowLabel,
} from "../core/map-places";
import type { PlaceRank } from "../core/place-ranks";
import type { PlaceResult, UserLocation } from "../types";

/** The table's sortable columns (Map-desktop `table`). */
export type TableColumn =
  "rank" | "name" | "kind" | "band" | "distance" | "added";
export type TableSort = { column: TableColumn; direction: "asc" | "desc" };

const COLUMNS: readonly { column: TableColumn; label: string; end?: true }[] = [
  { column: "rank", label: "#" },
  { column: "name", label: "Name" },
  { column: "kind", label: "Kind" },
  { column: "band", label: "Band" },
  { column: "distance", label: "Distance", end: true },
  { column: "added", label: "Added" },
];

/** A row's rank, with when the place joined its list (F-190), if known. */
export type TableRank = PlaceRank & { readonly addedAt?: string | null };

/** `addedAt` as a time, or null when the place is on no list. */
const addedTime = (rank: TableRank | null | undefined): number | null => {
  const at = rank?.addedAt ? Date.parse(rank.addedAt) : Number.NaN;
  return Number.isNaN(at) ? null : at;
};

/**
 * The table's rows in a column's order. A place without the column's value
 * (no rank, no band, no distance) sorts last either way, so flipping the
 * direction never brings the blanks to the top.
 */
export function sortTable(
  places: readonly PlaceResult[],
  sort: TableSort,
  origin: UserLocation | null,
  ranks: ReadonlyMap<string, TableRank>,
): PlaceResult[] {
  const value = (place: PlaceResult): number | string | null => {
    switch (sort.column) {
      case "rank":
        return ranks.get(place.id)?.rank ?? null;
      case "band": {
        const band = ranks.get(place.id)?.band;
        // Best band first when ascending.
        return band ? -band : null;
      }
      case "distance":
        return distanceTo(place, origin);
      case "added":
        return addedTime(ranks.get(place.id));
      case "kind":
        return categoryWords(place.primary_category).toLowerCase();
      case "name":
        return place.name.toLowerCase();
    }
  };
  const flip = sort.direction === "asc" ? 1 : -1;
  return [...places].sort((a, b) => {
    const va = value(a);
    const vb = value(b);
    if (va === null || vb === null) {
      return va === vb ? 0 : va === null ? 1 : -1;
    }
    const order =
      typeof va === "number" && typeof vb === "number"
        ? va - vb
        : String(va).localeCompare(String(vb));
    return order * flip;
  });
}

/**
 * DSB-23, Map-desktop `table` (Advanced 1, L28): the panel's rows as a
 * sortable table: #, Name, Kind, Band, Distance, Added. A column head sorts
 * by it (again: the other way), and says so with `aria-sort`; Added sorts
 * newest first. A row opens the pane like a list row (its name is the
 * button), and hovering it lights its pin. Added (F-190) is when the place
 * joined its list (`MapPlaceRank.addedAt`), blank when it is on none.
 */
export function PlaceTable({
  places,
  origin,
  ranks,
  selectedId,
  openId,
  hoveredId,
  isPicked,
  onOpen,
  onPick,
  onHover,
  rowRef,
  initialSort = { column: "rank", direction: "asc" },
  className,
}: {
  places: readonly PlaceResult[];
  origin: UserLocation | null;
  ranks: ReadonlyMap<string, TableRank>;
  /** The keyboard's selection (J, K). */
  selectedId: string | null;
  /** The place the pane is open on. */
  openId: string | null;
  hoveredId: string | null;
  isPicked: (id: string) => boolean;
  onOpen: (place: PlaceResult) => void;
  /** ⌘-click: pick for a plan (DSB-24). */
  onPick: (place: PlaceResult) => void;
  onHover: (id: string | null) => void;
  rowRef?: (id: string) => (element: HTMLElement | null) => void;
  initialSort?: TableSort;
  className?: string;
}) {
  const [sort, setSort] = useState<TableSort>(initialSort);
  const [units] = useUnits();
  const rows = sortTable(places, sort, origin, ranks);

  const sortBy = (column: TableColumn) => {
    feedback("tick");
    setSort((now) =>
      now.column === column
        ? { column, direction: now.direction === "asc" ? "desc" : "asc" }
        : { column, direction: column === "added" ? "desc" : "asc" },
    );
  };

  return (
    <table
      data-slot="map-table"
      aria-label="Places in view"
      className={cn("w-full border-collapse text-left", className)}
    >
      <thead>
        <tr className="border-edge border-b">
          {COLUMNS.map(({ column, label, end }) => {
            // F-117: without a position the Distance column is empty, so
            // it is a heading, not a sort.
            if (column === "distance" && origin === null) {
              return (
                <th
                  key={column}
                  scope="col"
                  className={cn(
                    "t-cap px-2 font-normal text-ink-2",
                    end && "text-right",
                  )}
                >
                  {label}
                </th>
              );
            }
            const on = sort.column === column;
            const Arrow = sort.direction === "asc" ? ArrowUp : ArrowDown;
            return (
              <th
                key={column}
                scope="col"
                aria-sort={
                  on
                    ? sort.direction === "asc"
                      ? "ascending"
                      : "descending"
                    : undefined
                }
                className={cn("p-0 font-normal", end && "text-right")}
              >
                <button
                  type="button"
                  onClick={() => sortBy(column)}
                  className={cn(
                    "t-cap inline-flex min-h-11 items-center gap-1 rounded-sm px-2 text-ink-2 outline-none focus-visible:outline-2 focus-visible:outline-solid focus-visible:outline-act-ink",
                    on && "text-ink",
                  )}
                >
                  {label}
                  {on && (
                    <Arrow
                      aria-hidden
                      strokeWidth={ICON_STROKE}
                      className="size-4"
                    />
                  )}
                </button>
              </th>
            );
          })}
        </tr>
      </thead>
      <tbody>
        {rows.map((place) => {
          const rank = ranks.get(place.id) ?? null;
          const meters = distanceTo(place, origin);
          const open = place.id === openId;
          const lit =
            place.id === hoveredId ||
            place.id === selectedId ||
            isPicked(place.id);
          return (
            <tr
              key={place.id}
              ref={rowRef?.(place.id)}
              data-selected={place.id === selectedId ? "" : undefined}
              onMouseEnter={() => onHover(place.id)}
              onMouseLeave={() => onHover(null)}
              className={cn(
                "relative border-hair border-b",
                lit && "bg-raised",
                open && "bg-sel ring-2 ring-ring ring-inset",
              )}
            >
              <td className="w-14 px-2 py-2">
                {rank?.band ? (
                  <RankChip
                    rank={rank.rank}
                    band={rank.band}
                    crown={rank.rank === 1}
                  />
                ) : null}
              </td>
              <td className="t-body px-2 py-2 text-ink">
                <button
                  type="button"
                  data-slot="map-table-open"
                  // F-35: the pane (`id="place-pane"`) is mounted only while a
                  // place is open, so the row names it only then.
                  aria-controls={openId !== null ? "place-pane" : undefined}
                  aria-current={open ? "true" : undefined}
                  aria-label={placeRowLabel(place, origin, rank, units)}
                  onClick={(event) => {
                    if (event.metaKey || event.ctrlKey) onPick(place);
                    else onOpen(place);
                  }}
                  {...pressFeedback()}
                  className={cn(
                    "text-left outline-none after:absolute after:inset-0 focus-visible:after:outline-2 focus-visible:after:outline-act-ink focus-visible:after:-outline-offset-2",
                    // DESK-26: the open row's ring is the one ring.
                    open && "focus-visible:after:outline-none",
                  )}
                >
                  {place.name}
                </button>
              </td>
              <td className="t-cap px-2 py-2 text-ink-2">
                {[closedWords(place), categoryWords(place.primary_category)]
                  .filter(Boolean)
                  .join(" · ")}
              </td>
              <td className="t-cap px-2 py-2 text-ink-2">
                {rank?.band ? bandName(rank.band) : ""}
              </td>
              <td className="t-cap tabular px-2 py-2 text-right text-ink-2">
                {meters === null ? "" : distanceWords(meters, units)}
              </td>
              <td className="t-cap tabular px-2 py-2 text-ink-2">
                {rank?.addedAt && addedTime(rank) !== null ? (
                  <Timestamp iso={rank.addedAt} precision="date" />
                ) : null}
              </td>
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}
