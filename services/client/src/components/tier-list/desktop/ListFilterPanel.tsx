"use client";

import { useMemo, useState } from "react";
import { FilterChip } from "@/components/app/FilterChip";
import { Close, Filter, ICON_STROKE } from "@/components/app/icons";
import { useOverlayLayer } from "@/components/app/overlays/layers";
import { type Band, BandMarker } from "@/components/app/parts/Rank";
import type { UserLocation } from "@/components/map/types";
import { Button } from "@/components/ui/button";
import { formatDistanceIn, useUnits } from "@/components/user/units";
import { cn } from "@/lib/utils";
import {
  filterCount,
  type ListFilter,
  type NearRadius,
  NO_FILTER,
  nearRadiiFor,
  toggleFacet,
} from "../adapter";
import type { TierListItemDisplay } from "../types";
import {
  FILTER_GROUP_PREVIEW,
  filterGroups,
  filterTally,
  toggleNear,
} from "./panels";

export type ListFilterPanelProps = {
  /** Every row of the list (L26: the desktop page loads them all). */
  items: readonly TierListItemDisplay[];
  /** "place", "wine", …: which facets the panel offers. */
  listType: string;
  filter: ListFilter;
  onFilterChange: (filter: ListFilter) => void;
  /** Your point, for Near me's counts; without it the chips carry none. */
  origin?: UserLocation | null;
  /** A Near me chip turned on before your point is known: ask for it. */
  onNeedLocation?: () => void;
  /** Close the panel (X, or its close button); the side column goes back to Insights. */
  onClose: () => void;
  className?: string;
};

/**
 * DSB-64, Lists-desktop `filter`: the 360 side column's Filter, non-modal.
 * The header counts what the filter keeps ("12 of 113", updated in place for
 * assistive tech), Clear and close; then a group per facet (Near me, the
 * list type's facets, Band), each value a toggle chip with how many rows
 * have it. A group longer than six shows "N more".
 */
export function ListFilterPanel({
  items,
  listType,
  filter,
  onFilterChange,
  origin = null,
  onNeedLocation,
  onClose,
  className,
}: ListFilterPanelProps) {
  // F-175 (F-166, FR-1): Near me's chips read in this device's units, as the
  // page's own chips do.
  const [units] = useUnits();
  const inUnits = useMemo(
    () =>
      units === "km"
        ? undefined
        : (metres: number) => formatDistanceIn(metres, units),
    [units],
  );
  // F-232 (FR-13): in miles the chips are the clean 1 mi and 5 mi, each
  // filtering at the distance it names.
  const groups = filterGroups(
    items,
    listType,
    filter,
    origin,
    inUnits,
    nearRadiiFor(units),
  );
  const tally = filterTally(items, filter, origin);
  const active = filterCount(filter) > 0;
  const [expanded, setExpanded] = useState<ReadonlySet<string>>(
    () => new Set(),
  );
  // F-98: Esc closes the panel when it is the top layer, as the compare and
  // place panes do (the shell's Escape closes the top layer).
  useOverlayLayer(true, onClose, { escape: true });

  return (
    <aside
      aria-label="Filter"
      data-slot="list-filter-panel"
      className={cn("flex w-90 shrink-0 flex-col", className)}
    >
      <div className="flex h-17 shrink-0 items-center gap-2">
        <h2 className="t-section-sm m-0 flex-1 text-ink">Filter</h2>
        <output aria-live="polite" className="t-cap tabular text-ink-2">
          {tally.label}
        </output>
        <Button
          variant="ghost"
          size="sm"
          disabled={!active}
          onClick={() => onFilterChange(NO_FILTER)}
        >
          Clear
        </Button>
        <Button
          variant="ghost"
          size="icon-sm"
          aria-label="Close the filter"
          aria-keyshortcuts="X Escape"
          onClick={onClose}
        >
          <Close aria-hidden strokeWidth={ICON_STROKE} />
        </Button>
      </div>
      {/* biome-ignore lint/a11y/useSemanticElements: the board's named region, not a landmark section */}
      <div
        role="region"
        aria-label="Filters"
        className="flex min-h-0 flex-1 flex-col gap-5 overflow-y-auto pb-6"
      >
        {groups.map((group) => {
          const open = expanded.has(group.key);
          const shown =
            open || group.chips.length <= FILTER_GROUP_PREVIEW + 1
              ? group.chips
              : group.chips.slice(0, FILTER_GROUP_PREVIEW);
          const hidden = group.chips.length - shown.length;
          return (
            // biome-ignore lint/a11y/useSemanticElements: a group of toggles, not a form fieldset
            <div
              key={group.key}
              role="group"
              aria-label={group.title}
              className="flex flex-col gap-2"
            >
              <span className="t-cap text-ink-2">{group.title}</span>
              <div className="flex flex-wrap gap-2">
                {shown.map((chip) => (
                  <FilterChip
                    key={chip.value}
                    selected={chip.on}
                    count={chip.count}
                    aria-label={`${chip.label}${chip.count === undefined ? "" : `, ${chip.count} ${chip.count === 1 ? "entry" : "entries"}`}${chip.on ? ", on" : ""}`}
                    icon={
                      group.key === "band" ? (
                        <BandMarker
                          band={Number(chip.value) as Band}
                          className="h-2 w-2 rounded-full"
                        />
                      ) : undefined
                    }
                    className={cn(
                      "h-9",
                      chip.count === 0 && !chip.on && "text-ink-3",
                    )}
                    onClick={() => {
                      onFilterChange(
                        group.key === "near"
                          ? toggleNear(filter, Number(chip.value) as NearRadius)
                          : toggleFacet(filter, group.key, chip.value),
                      );
                      // F-266: Near me before your point is known asks for
                      // it; the radius applies once it arrives.
                      if (group.key === "near" && origin === null && !chip.on)
                        onNeedLocation?.();
                    }}
                  >
                    {chip.label}
                  </FilterChip>
                ))}
                {hidden > 0 && (
                  <FilterChip
                    selected={false}
                    className="h-9"
                    aria-label={`Show ${hidden} more ${group.title.toLowerCase()}`}
                    onClick={() =>
                      setExpanded((current) => new Set(current).add(group.key))
                    }
                  >
                    {hidden} more
                  </FilterChip>
                )}
              </div>
            </div>
          );
        })}
      </div>
    </aside>
  );
}

/**
 * DSB-65, Lists-desktop `filter-none`: where the rows were, when the filter
 * keeps none. One action, Clear filters.
 */
export function ListFilterNoMatch({
  noun = "places",
  onClearFilters,
}: {
  /** The list's plural noun: "No places match", "No wines match". */
  noun?: string;
  onClearFilters: () => void;
}) {
  return (
    <div
      data-slot="list-filter-none"
      className="flex flex-col items-center gap-3 py-16 text-center"
    >
      <span
        aria-hidden
        className="flex size-12 items-center justify-center rounded-full bg-raised text-ink-2"
      >
        <Filter strokeWidth={ICON_STROKE} />
      </span>
      <p className="t-title m-0 text-ink">No {noun} match</p>
      <Button variant="ghost" onClick={onClearFilters}>
        Clear filters
      </Button>
    </div>
  );
}
