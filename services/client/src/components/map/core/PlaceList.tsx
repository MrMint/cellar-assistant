"use client";

import { Fragment, type RefObject, useEffect, useRef } from "react";
import { EmptyState } from "@/components/app/EmptyState";
import {
  ChevronRight,
  ICON_STROKE,
  Place as PlaceGlyph,
  Search,
} from "@/components/app/icons";
import { Link } from "@/components/app/Link";
import { pressFeedback } from "@/components/app/overlays/press";
import { PlaceRow } from "@/components/app/parts/PlaceRow";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { useUnits } from "@/components/user/units";
import { cn } from "@/lib/utils";
import type { PlaceResult, UserLocation } from "../types";
import { inViewCountText, inViewRemainderText } from "./in-view-count";
import { MapOfflineEmpty } from "./MapOfflineEmpty";
import {
  googleMapsSearchHref,
  type PlaceGroup,
  placeMeta,
  placeRowLabel,
  searchGroups,
} from "./map-places";
import { NO_TOWN, type OwnPoint, type TownChip } from "./own-places";
import { placeGlyph } from "./place-glyph";
import type { PlaceRank } from "./place-ranks";

/**
 * The line under the rows for the places in view the list does not hold:
 * the heading counts them. To z12 the map folds them into clusters, which
 * hold a count, not their places, so the list says where they are (F-12,
 * FR-6). W2-P3: from z13 there are no clusters (L17): every place is a
 * point or a dot, and the rest are only not listed yet (a later page, or
 * past the list's cap), so the line counts them and says nothing of
 * clusters.
 */
export function clusteredWords(
  clustered: number,
  listed: number,
  pointsOnly = false,
): string {
  const count = inViewRemainderText(listed + clustered, listed);
  const capped = count.startsWith("more than");
  const places = clustered === 1 && !capped ? "place" : "places";
  const more = listed === 0 ? "" : capped ? "other " : "more ";
  const words = pointsOnly
    ? `${count} ${more}${places} in view.`
    : `${count} ${more}${places} in clusters on the map. Zoom in to list them.`;
  return words.charAt(0).toUpperCase() + words.slice(1);
}

const NO_RANKS: ReadonlyMap<string, PlaceRank> = new Map();

/** How near its scroller's foot the list's end must be to read on. */
const END_MARGIN = "0px 0px 600px 0px";

/** The element whose box clips `element`: its nearest non-visible overflow. */
const clipOf = (element: Element): Element | null => {
  for (let up = element.parentElement; up !== null; up = up.parentElement) {
    if (getComputedStyle(up).overflowY !== "visible") return up;
  }
  return null;
};

/**
 * FR-3: calls `onEnd` while the mark is within `margin` of its scroller's
 * foot (`root`, else the nearest clipping ancestor), so the list asks for its
 * next page only when it is open and scrolled near its end. A collapsed
 * sheet's short box keeps the mark far below it, so it asks for nothing. A
 * new `onEnd` (the list passes none while a page is in flight) observes
 * again, so a page that leaves the mark in reach asks for the next.
 */
export function useEndReached<T extends Element = HTMLElement>(
  onEnd: (() => void) | undefined,
  root?: RefObject<Element | null>,
  margin = END_MARGIN,
) {
  const ref = useRef<T | null>(null);
  useEffect(() => {
    const target = ref.current;
    if (onEnd === undefined || target === null) return;
    if (typeof IntersectionObserver === "undefined") return;
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) onEnd();
      },
      { root: root?.current ?? clipOf(target), rootMargin: margin },
    );
    observer.observe(target);
    return () => observer.disconnect();
  }, [onEnd, root, margin]);
  return ref;
}

/**
 * W2-P4 (FR-3): a new view (a move, a new filter) puts the list back at its
 * top. Page 1 replaces the old rows; left scrolled deep, the list's end
 * stays in reach and every later page would load with no scroll at all,
 * the person landing hundreds of rows into the new list.
 */
export function useTopOnNewView<T extends Element = HTMLElement>(
  viewKey: string | null,
) {
  const ref = useRef<T | null>(null);
  const seen = useRef(viewKey);
  useEffect(() => {
    if (viewKey === seen.current) return;
    seen.current = viewKey;
    const target = ref.current;
    const scroller = target === null ? null : clipOf(target);
    if (scroller !== null) scroller.scrollTop = 0;
  }, [viewKey]);
  return ref;
}

function EndMark({ onEnd }: { onEnd: () => void }) {
  const ref = useEndReached<HTMLLIElement>(onEnd);
  return <li ref={ref} aria-hidden data-slot="map-list-more" className="h-0" />;
}

/** "Coffee, Bar": the filters a search is limited by (MAP-1). */
const filterWords = (filters: readonly string[]): string => filters.join(", ");

/**
 * MAP-1: over a filtered search's hits, what limits them and the way out.
 * The phone puts the chips away while searching, so nothing else says so.
 */
export function SearchFilterNote({
  filters,
  onClear,
}: {
  filters: readonly string[];
  onClear?: () => void;
}) {
  if (filters.length === 0) return null;
  return (
    <div
      data-slot="map-search-filter"
      className="flex min-h-11 items-center justify-between gap-2"
    >
      <span className="t-body text-ink-2">Only {filterWords(filters)}</span>
      <Button variant="outline" onClick={onClear}>
        Clear filter
      </Button>
    </div>
  );
}

/**
 * A search with no hits. MAP-1: under a filter it claims only what it knows,
 * and its first way on is to clear the filter, not to add a duplicate.
 */
export function SearchNone({
  query,
  filters,
  onClearFilters,
  onAddPlace,
  children,
}: {
  query: string;
  filters: readonly string[];
  onClearFilters?: () => void;
  onAddPlace: () => void;
  /** The other ways out, under Add a place. */
  children?: React.ReactNode;
}) {
  const filtered = filters.length > 0;
  return (
    <EmptyState
      illustration={
        <EmptyDisc>
          <Search aria-hidden strokeWidth={ICON_STROKE} />
        </EmptyDisc>
      }
      title={
        filtered
          ? `No place called “${query}” in ${filterWords(filters)}`
          : `No place called “${query}”`
      }
      description={filtered ? "The filter may be hiding it." : undefined}
      action={
        <div className="flex flex-col items-center gap-2">
          {filtered && <Button onClick={onClearFilters}>Clear filter</Button>}
          <Button
            variant={filtered ? "outline" : "default"}
            onClick={onAddPlace}
          >
            Add a place
          </Button>
          {children}
        </div>
      }
    />
  );
}

/**
 * Nothing in view. FRESH-15: with places of yours past the view's edge, the
 * way on is the nearest town of them; Add a place comes second.
 */
export function NoneInView({
  nearest,
  onShowPoints,
  onAddPlace,
}: {
  nearest?: TownChip;
  onShowPoints?: (points: readonly OwnPoint[]) => void;
  onAddPlace: () => void;
}) {
  const show = nearest !== undefined && onShowPoints !== undefined;
  return (
    <EmptyState
      illustration={
        <EmptyDisc>
          <PlaceGlyph aria-hidden strokeWidth={ICON_STROKE} />
        </EmptyDisc>
      }
      title="No places in view"
      action={
        <div className="flex flex-col items-center gap-2">
          {show && (
            <Button onClick={() => onShowPoints(nearest.points)}>
              {nearest.town === NO_TOWN
                ? `Show the ${nearest.count} nearest`
                : `Show ${nearest.count} in ${nearest.town}`}
            </Button>
          )}
          <Button variant={show ? "outline" : "default"} onClick={onAddPlace}>
            Add a place
          </Button>
        </div>
      }
    />
  );
}

/** The empty frame (R8): a 48 glyph in a 96 disc, one solid way forward. */
function EmptyDisc({ children }: { children: React.ReactNode }) {
  return (
    <span className="flex size-24 items-center justify-center rounded-full bg-raised text-glyph [&_svg]:size-12">
      {children}
    </span>
  );
}

/** The list's heading: "In view 7", "Places 42"; a section head is 20/24. */
function Heading({
  title,
  count,
  level = 2,
  action,
}: {
  title: string;
  count: number;
  level?: 2 | 3;
  action?: React.ReactNode;
}) {
  const H = level === 2 ? "h2" : "h3";
  return (
    <div className="flex min-h-11 items-center gap-2">
      <H className="t-title m-0 font-light text-ink">{title}</H>
      <span className="t-cap tabular text-ink-2">{inViewCountText(count)}</span>
      {action !== undefined && <span className="ml-auto">{action}</span>}
    </div>
  );
}

/**
 * The map's list (Map board `list`, `search`, `search-none`,
 * `list-map-empty`; desktop/Places): a heading with its count, then the
 * kit's place rows (RA-17) in one panel parted by hairlines, nearest first.
 * A row is one button that opens the quick card (`onOpen`), named "{name},
 * {band}, #{rank}, {kind}, {distance}". A search reads "Places N" with Show
 * on map, its hits grouped "Within 2 km" and "Farther away". A search that
 * finds nothing says "No place called …" with Add a place and Search Google
 * Maps. While the places load it draws skeleton rows, and while their load
 * has failed it claims nothing (STATES-2): the map's pill says so.
 */
export function PlaceList({
  places,
  origin,
  title,
  headed = false,
  loading,
  failed = false,
  query,
  globalSearch,
  selectedId,
  ranks = NO_RANKS,
  onOpen,
  onAddPlace,
  onSearchEverywhere,
  onShowOnMap,
  emptyList,
  clustered = 0,
  pointsOnly = false,
  viewKey = null,
  onEndReached,
  visited = false,
  onClearVisited,
  filters = [],
  onClearFilters,
  nearest,
  onShowPoints,
  offline = false,
  className,
}: {
  places: readonly PlaceResult[];
  origin: UserLocation | null;
  /** "In view", or "Places" while searching. */
  title: string;
  /** What holds the list already says the title and count (VQ-14). */
  headed?: boolean;
  loading: boolean;
  /** The places' last load failed: no empty claim (STATES-2). */
  failed?: boolean;
  /** The search as typed, trimmed; "" when not searching. */
  query: string;
  globalSearch: boolean;
  /** Desktop: the row whose pane is open. */
  selectedId?: string | null;
  /** The viewer's rank per place (`usePlaceRanks`). */
  ranks?: ReadonlyMap<string, PlaceRank>;
  onOpen: (index: number) => void;
  onAddPlace: () => void;
  onSearchEverywhere: () => void;
  /** PLC-18: take the search's hits to the map (phone). */
  onShowOnMap?: () => void;
  /**
   * A list's map with nothing on the list (PLC-23, Q-98): its empty frame,
   * whose Add a place opens the list's add sheet.
   */
  emptyList?: { href: string } | null;
  /** Places folded into clusters in view; counted, not listed. */
  clustered?: number;
  /** W2-P3: from z13 the map draws no clusters (L17). */
  pointsOnly?: boolean;
  /** W2-P4: In view's box and filters; a new one scrolls the list to its top. */
  viewKey?: string | null;
  /**
   * FR-3: the list is open and scrolled near its end: read the next page.
   * Undefined while a page is in flight or there is none.
   */
  onEndReached?: () => void;
  /**
   * F-77 (FR-11): only places you've been are shown. An empty view says so
   * and offers to clear it, never "No places in view" with no reason.
   */
  visited?: boolean;
  onClearVisited?: () => void;
  /** MAP-1: the filters a search is limited by, as words. */
  filters?: readonly string[];
  onClearFilters?: () => void;
  /** FRESH-15: the nearest town of yours beyond the view. */
  nearest?: TownChip;
  onShowPoints?: (points: readonly OwnPoint[]) => void;
  /** MAP-14: no connection: the rows are the last ones loaded. */
  offline?: boolean;
  className?: string;
}) {
  const topRef = useTopOnNewView<HTMLElement>(viewKey);
  const indexOf = new Map(places.map((place, index) => [place.id, index]));
  const [units] = useUnits();
  const searching = query !== "";

  if (places.length === 0 && (searching || clustered === 0)) {
    if (loading) {
      return (
        <div
          data-slot="map-list"
          aria-busy="true"
          className={cn("flex flex-col", className)}
        >
          <span className="sr-only">Loading places</span>
          {[0, 1, 2].map((n) => (
            <div key={n} className="flex min-h-14 items-center gap-3">
              <Skeleton className="size-10 shrink-0 rounded-sm" />
              <div className="flex flex-1 flex-col gap-1.5">
                <Skeleton className="h-4 w-2/3 rounded-sm" />
                <Skeleton className="h-3 w-1/2 rounded-sm" />
              </div>
            </div>
          ))}
        </div>
      );
    }
    if (failed) return <div data-slot="map-list" className={className} />;
    if (emptyList && !searching) {
      return (
        <div data-slot="map-list" className={className}>
          <EmptyState
            illustration={
              <EmptyDisc>
                <PlaceGlyph aria-hidden strokeWidth={ICON_STROKE} />
              </EmptyDisc>
            }
            title="No places on this list yet"
            action={
              <Button asChild>
                <Link href={emptyList.href}>Add a place</Link>
              </Button>
            }
          />
        </div>
      );
    }
    return (
      <div data-slot="map-list" className={className}>
        {searching ? (
          <SearchNone
            query={query}
            filters={filters}
            onClearFilters={onClearFilters}
            onAddPlace={onAddPlace}
          >
            {/* F-69 (FI3-27): a way out, drawn in ink with an ink-3
                    chevron (Map search-none), not a teal action. */}
            <Button variant="quiet" asChild className="gap-1 text-ink">
              <a
                data-slot="map-search-google"
                href={googleMapsSearchHref(query)}
                target="_blank"
                rel="noopener noreferrer"
              >
                Search Google Maps
                <ChevronRight
                  aria-hidden
                  strokeWidth={ICON_STROKE}
                  className="text-ink-3"
                />
              </a>
            </Button>
            {!globalSearch && (
              <Button variant="quiet" onClick={onSearchEverywhere}>
                Search everywhere
              </Button>
            )}
          </SearchNone>
        ) : offline ? (
          <MapOfflineEmpty />
        ) : visited ? (
          <EmptyState
            illustration={
              <EmptyDisc>
                <PlaceGlyph aria-hidden strokeWidth={ICON_STROKE} />
              </EmptyDisc>
            }
            title="No visited places in view"
            description="Move the map, or clear Visited to see every place."
            action={
              <Button onClick={() => onClearVisited?.()}>Clear Visited</Button>
            }
          />
        ) : (
          <NoneInView
            nearest={nearest}
            onShowPoints={onShowPoints}
            onAddPlace={onAddPlace}
          />
        )}
      </div>
    );
  }

  const groups: PlaceGroup[] = searching
    ? searchGroups(places, origin, units, query)
    : [{ title: null, places }];

  const endAt =
    onEndReached !== undefined && !searching ? places.length - 1 : -1;
  const rows = (run: readonly PlaceResult[]) => (
    <ul className="m-0 flex list-none flex-col p-0">
      {run.map((place, n) => {
        const index = indexOf.get(place.id) ?? 0;
        const selected = place.id === selectedId;
        const rank = ranks.get(place.id) ?? null;
        const row = (
          <li key={place.id}>
            <PlaceRow
              className={cn(selected && "bg-sel")}
              glyph={placeGlyph(place)}
              where={placeMeta(place, origin, rank, units)}
              rank={
                rank?.band
                  ? { rank: rank.rank, band: rank.band, crown: rank.rank === 1 }
                  : undefined
              }
              name={
                <button
                  type="button"
                  data-slot="map-list-open"
                  aria-haspopup="dialog"
                  aria-label={placeRowLabel(place, origin, rank, units)}
                  aria-current={selected ? "true" : undefined}
                  onClick={() => onOpen(index)}
                  {...pressFeedback()}
                  className="text-left outline-none after:absolute after:inset-0 after:rounded-sm focus-visible:after:outline-2 focus-visible:after:outline-act-ink focus-visible:after:-outline-offset-2"
                >
                  {place.name}
                </button>
              }
            />
          </li>
        );
        return n === endAt && onEndReached !== undefined ? (
          <Fragment key={place.id}>
            {row}
            <EndMark onEnd={onEndReached} />
          </Fragment>
        ) : (
          row
        );
      })}
    </ul>
  );

  return (
    <section
      ref={topRef}
      data-slot="map-list"
      aria-label={title}
      className={cn("flex flex-col gap-2", className)}
    >
      {!headed && (
        <Heading
          title={title}
          count={places.length + clustered}
          action={
            searching && onShowOnMap ? (
              <Button variant="outline" onClick={onShowOnMap}>
                <PlaceGlyph aria-hidden strokeWidth={ICON_STROKE} />
                Show on map
              </Button>
            ) : undefined
          }
        />
      )}
      {searching && (
        <SearchFilterNote filters={filters} onClear={onClearFilters} />
      )}
      {offline && !searching && (
        <p role="status" className="t-cap m-0 text-ink-2">
          Offline, showing what was loaded
        </p>
      )}
      {groups.map((group) =>
        group.title === null ? (
          <div key="all">{rows(group.places)}</div>
        ) : (
          <section
            key={group.title}
            aria-label={group.title}
            className="flex flex-col"
          >
            <Heading
              title={group.title}
              count={group.places.length}
              level={3}
            />
            {rows(group.places)}
          </section>
        ),
      )}
      {clustered > 0 && (
        // F-68 (FI3-13): the line stays whole at the foot of the dock's
        // scroll, never sliced at the dock's edge. R-490: it is the dock's
        // full-width foot, over the scroller's own padding (px-4 pb-4), so
        // no row shows beside or under it.
        <p
          data-slot="map-list-clustered"
          className="t-cap sticky -bottom-4 -mx-4 mt-0 -mb-4 border-rule border-t bg-surface-1 px-4 py-3 text-ink-2"
        >
          {clusteredWords(clustered, places.length, pointsOnly)}
        </p>
      )}
    </section>
  );
}
