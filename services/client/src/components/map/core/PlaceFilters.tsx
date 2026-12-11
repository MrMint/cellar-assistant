"use client";

import type { WheelEvent } from "react";
import { FilterChip } from "@/components/app/FilterChip";
import { Check, Lists } from "@/components/app/icons";
import { BeerGlyph, WineGlyph } from "@/components/app/parts/glyphs";
import { BANDS, type Band, BandMarker } from "@/components/app/parts/Rank";
import { feedback } from "@/lib/feedback";
import { cn } from "@/lib/utils";
import { FILTER_KINDS, type FilterKind } from "./map-places";
import { KIND_GLYPH } from "./place-glyph";

/** One vocabulary on phone and desktop (WALK-31, RA-5 LABELS). */
export const KIND_WORDS: Record<FilterKind, string> = {
  coffee: "Coffee",
  food: "Food",
  bar: "Bar",
  beer: "Beer",
  wine: "Wine",
};

/** Each chip's 16 px neutral glyph (Map board `GLYPH`). */
const FILTER_GLYPH = {
  coffee: KIND_GLYPH.coffee,
  food: KIND_GLYPH.food,
  bar: KIND_GLYPH.bar,
  beer: BeerGlyph,
  wine: WineGlyph,
} as const satisfies Record<FilterKind, unknown>;

/** The chip row: one sideways row that fades at the edge it scrolls past. */
const ROW =
  "flex min-w-0 gap-2 overflow-x-auto [scrollbar-width:none] [mask-image:linear-gradient(to_right,#000_calc(100%-32px),transparent)]";

/**
 * W2-D8 (the owner's ask): desktop's rows are one row too. Wrapped, the
 * panel's six kind chips took two rows (96 px) at 1440, as did a list's band
 * chips; at 44 px targets they need about 580 px and the panel's row has
 * 367. So they scroll sideways under the edge fade, as the phone's and the
 * town chips do, and a mouse wheel scrolls them as well as a trackpad.
 */
export const onWheelSideways = (event: WheelEvent<HTMLElement>) => {
  const row = event.currentTarget;
  if (row.scrollWidth <= row.clientWidth) return;
  if (Math.abs(event.deltaX) >= Math.abs(event.deltaY)) return;
  row.scrollLeft += event.deltaY;
};

/**
 * The map's filter row (Map board; desktop/Places): "Mine" (the owner's own
 * place lists, the list glyph), then the kinds, each a 16 px neutral glyph
 * and a word. No counts on the chips (W-2, PLC-4): the heading counts once.
 * One sideways row of 44 chips with an edge fade. Desktop draws the same
 * set: the board has no All chip (DSB-2; none lit is every place).
 */
export function PlaceFilters({
  kinds,
  mine,
  mineAvailable,
  onKindsChange,
  onMineChange,
  listName = null,
  visited = false,
  onVisitedClear,
  variant = "phone",
  className,
}: {
  kinds: readonly FilterKind[];
  /** @deprecated Desktop's All chip is gone (DSB-2); ignored. */
  total?: number;
  mine: boolean;
  /** The owner has a place list to filter by. */
  mineAvailable: boolean;
  onKindsChange: (kinds: FilterKind[]) => void;
  onMineChange: (on: boolean) => void;
  /**
   * F-191: a list's `/map?list=` link names its list here, lit, in place of
   * Mine (which a friend's list must not light, CC-6); a tap clears it.
   * Desktop only: a phone's list map has its own bar and band chips.
   */
  listName?: string | null;
  /**
   * F-77 (FR-11): the map is showing only places you've been (Me's places
   * link). A lit "Visited" chip says so; a tap clears it.
   */
  visited?: boolean;
  onVisitedClear?: () => void;
  variant?: "phone" | "desktop";
  className?: string;
}) {
  const toggle = (kind: FilterKind) => {
    feedback("tick");
    onKindsChange(
      kinds.includes(kind) ? kinds.filter((k) => k !== kind) : [...kinds, kind],
    );
  };

  return (
    <fieldset
      aria-label="Filter places"
      data-slot="map-filters"
      className={cn(ROW, className)}
      onWheel={variant === "desktop" ? onWheelSideways : undefined}
    >
      {visited && (
        <FilterChip
          selected
          icon={<Check aria-hidden />}
          onClick={() => {
            feedback("tick");
            onVisitedClear?.();
          }}
        >
          Visited
        </FilterChip>
      )}
      {listName !== null ? (
        <FilterChip
          selected
          icon={<Lists aria-hidden />}
          onClick={() => {
            feedback("tick");
            onMineChange(false);
          }}
        >
          {listName}
        </FilterChip>
      ) : (
        mineAvailable && (
          <FilterChip
            selected={mine}
            icon={<Lists aria-hidden />}
            onClick={() => {
              feedback("tick");
              onMineChange(!mine);
            }}
          >
            Mine
          </FilterChip>
        )
      )}
      {FILTER_KINDS.map((kind) => {
        const Glyph = FILTER_GLYPH[kind];
        return (
          <FilterChip
            key={kind}
            selected={kinds.includes(kind)}
            icon={<Glyph aria-hidden />}
            onClick={() => toggle(kind)}
          >
            {KIND_WORDS[kind]}
          </FilterChip>
        );
      })}
    </fieldset>
  );
}

/**
 * A list's map's band chips (Map board `list-map`, N-34, PLC-20): one per
 * band, its marker and its word; none lit is every band.
 */
export function BandFilters({
  bands,
  onBandsChange,
  wrap = false,
  className,
}: {
  bands: readonly Band[];
  onBandsChange: (bands: Band[]) => void;
  /**
   * @deprecated W2-D8: every row is one row now; desktop passes it to
   * scroll with a mouse wheel too.
   */
  wrap?: boolean;
  className?: string;
}) {
  return (
    <fieldset
      aria-label="Bands"
      data-slot="map-band-filters"
      className={cn(ROW, className)}
      onWheel={wrap ? onWheelSideways : undefined}
    >
      {BANDS.map(({ band, name }) => (
        <FilterChip
          key={band}
          selected={bands.includes(band)}
          icon={<BandMarker band={band} className="h-4 w-1" />}
          onClick={() => {
            feedback("tick");
            onBandsChange(
              bands.includes(band)
                ? bands.filter((b) => b !== band)
                : [...bands, band],
            );
          }}
        >
          {name}
        </FilterChip>
      ))}
    </fieldset>
  );
}
