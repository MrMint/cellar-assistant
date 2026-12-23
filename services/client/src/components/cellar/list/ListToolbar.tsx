"use client";

import { LayoutGrid } from "lucide-react";
import { type ReactNode, useState } from "react";
import { Close, ListView } from "@/components/app/icons";
import { CountFilters } from "@/components/app/parts/CountStrip";
import { SegmentedControl } from "@/components/app/SegmentedControl";
import { SearchField } from "@/components/shell/SearchField";
import { feedback } from "@/lib/feedback";
import { cn } from "@/lib/utils";
import { KindStrip, OpenSwitch } from "./KindStrip";
import type { ListView as View } from "./ListBody";
import {
  type CountNoun,
  countedTotal,
  type ListBottle,
  type ListFilter,
  type stripCounts,
  type wineStyleCounts,
} from "./model";

const VIEWS = [
  {
    value: "tiles" as const,
    label: "Tiles",
    icon: <LayoutGrid aria-hidden className="size-5" />,
  },
  {
    value: "rows" as const,
    label: "Rows",
    icon: <ListView aria-hidden className="size-5" />,
  },
];

/** From `md` the second view is the table (Cellars-desktop `table`). */
const DESK_VIEWS = [VIEWS[0], { ...VIEWS[1], label: "Table" }] as const;

/**
 * The bar over the list: the search, Select, Arrange and the view, then the
 * Show choice when it isn't "In cellar", then the filters.
 */
export function ListToolbar({
  desktop,
  search,
  searchLabel,
  pending,
  onSearch,
  select,
  arrange,
  view,
  onView,
  statusLabel,
  whereWords,
  onStatusClear,
  filters,
}: {
  desktop: boolean;
  search: string;
  /** The field's name: "Search this cellar". */
  searchLabel: string;
  /** A read is under way: the field says so. */
  pending: boolean;
  onSearch: (search: string | null) => void;
  /** The Select button. */
  select?: ReactNode;
  arrange: ReactNode;
  view: View;
  /** Absent for the Finished diary, which has no tiles to toggle (FI2-23). */
  onView?: (view: View) => void;
  /** "Finished" or "All"; null for what is in the cellar. */
  statusLabel: string | null;
  /** What clearing it shows: "what is in the cellar". */
  whereWords: string;
  onStatusClear: () => void;
  filters?: ReactNode;
}) {
  // Kept until focus leaves the whole row, or a tap on Arrange would move it
  // from under the finger.
  const [typing, setTyping] = useState(false);
  return (
    <div
      data-slot="cellar-list-toolbar"
      // H-17: beside the pane the strip and the controls take
      // a line each, never run under it.
      className="flex flex-col gap-3 md:flex-row md:flex-wrap md:items-center md:gap-2"
    >
      {/* biome-ignore lint/a11y/noStaticElementInteractions: it only hears where the focus is */}
      <div
        // R-415: where the field has no room to read what is typed (320 wide,
        // or large text), it takes the row and the rest goes under it.
        className={cn(
          "flex items-center gap-2 md:order-2 md:ml-auto",
          "max-md:has-[input:not(:placeholder-shown)]:flex-wrap",
          typing && "max-md:flex-wrap",
        )}
        onFocus={(event) => {
          if (event.target instanceof HTMLInputElement) setTyping(true);
        }}
        onBlur={(event) => {
          if (!event.currentTarget.contains(event.relatedTarget))
            setTyping(false);
        }}
      >
        {/* F-211: phone only; on desktop the header's
                            field searches the shelf. */}
        {!desktop && (
          // F-261: the server renders with `desktop`
          // false, so CSS hides it from md until then.
          <div
            className={cn(
              "@container flex-1 has-[input:not(:placeholder-shown)]:min-w-36 md:hidden",
              typing ? "min-w-36" : "min-w-0",
            )}
          >
            <SearchField
              aria-label={searchLabel}
              placeholder="Search"
              defaultValue={search}
              debounceTimeout={300}
              searching={pending}
              onDebounced={(value) =>
                onSearch(value.trim() === "" ? null : value)
              }
              // VA-8: with no room for the whole word
              // (320 wide), the magnifier says it alone.
              className="@max-[8.25rem]:[&_input]:placeholder:text-transparent"
            />
          </div>
        )}
        {select}
        {arrange}
        {/* FI2-23: the Finished diary has no tiles to toggle. */}
        {onView !== undefined && (
          <SegmentedControl
            aria-label="View"
            value={view}
            onValueChange={onView}
            options={desktop ? DESK_VIEWS : VIEWS}
            className="w-[92px] shrink-0 [&_[role=radio]>span:not(:has(svg))]:sr-only"
          />
        )}
      </div>
      {statusLabel !== null && (
        <button
          type="button"
          aria-pressed="true"
          aria-label={`${statusLabel}, show ${whereWords}`}
          data-slot="cellar-status-chip"
          onClick={() => {
            feedback("tick");
            onStatusClear();
          }}
          className="t-cap flex h-11 items-center gap-1.5 self-start rounded-md border border-ink bg-sel px-3 text-ink outline-none focus-visible:outline-2 focus-visible:outline-solid focus-visible:outline-act-ink focus-visible:outline-offset-2 md:order-1 md:self-center"
        >
          {statusLabel}
          <Close aria-hidden className="size-4" />
        </button>
      )}
      {filters}
    </div>
  );
}

/** Open and the kinds, then a wine's styles once Wine is chosen. */
export function ListFilters({
  bottles,
  keep = false,
  counts,
  wineStyles,
  filter,
  noun,
  onFilter,
}: {
  bottles: readonly ListBottle[];
  /** All bottles keeps the strip, at 0, when a search finds nothing. */
  keep?: boolean;
  counts: ReturnType<typeof stripCounts>;
  wineStyles: ReturnType<typeof wineStyleCounts>;
  filter: ListFilter;
  /** What the list counts in: bottles, or bags. */
  noun: CountNoun;
  onFilter: (filter: ListFilter) => void;
}) {
  return (
    <>
      {/* Cellars-Shelves `no-match`: a search that finds
                          nothing here draws no strip. */}
      {(keep || bottles.length > 0) && ( // biome-ignore lint/a11y/useSemanticElements: a group of toggle buttons, not a form fieldset.
        <div
          role="group"
          aria-label="Show only"
          className="flex min-w-0 gap-3 md:order-1 md:max-w-full"
        >
          {/* CELLAR-22: Open and a kind are two choices. */}
          <OpenSwitch
            on={filter.open}
            count={counts.open.count}
            noun={noun}
            onChange={(open) => onFilter({ ...filter, open })}
          />
          <KindStrip
            all={counts.all.count}
            kinds={counts.kinds}
            value={filter.type}
            noun={noun}
            onChange={(type) => onFilter({ ...filter, type, style: null })}
          />
        </div>
      )}
      {/* FRESH-2: Wine chosen, then red, white, sparkling. */}
      {(wineStyles.length > 1 || filter.style !== null) && (
        <CountFilters<string>
          aria-label="Wine style"
          all={{
            label: "All wine",
            count: countedTotal(
              bottles.filter((b) => b.type === "WINE"),
              filter.open,
            ),
          }}
          cells={wineStyles}
          value={filter.style}
          onValueChange={(style) => onFilter({ ...filter, style })}
          className="min-w-0 md:order-3 md:max-w-full md:[&_button]:min-w-16 md:[&_button]:px-2"
        />
      )}
    </>
  );
}
