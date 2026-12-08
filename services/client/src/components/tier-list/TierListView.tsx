"use client";

/**
 * The tier list's board (screens/Tier-list "Rows and scrubber", DECISIONS 37,
 * 38, 40b, 41; LST-2..5, LST-39, O-3): rows only, five bands that never
 * collapse, the scrubber on the left.
 *
 * - **Rows** (LST-2) sit in one card per band: the band-tinted rank tile
 *   first (the owner's own #1 alone wears the gold crown, CROSS-LOT 1), the
 *   name on up to two lines, "Coffee shop · Chicago" under it, and a chevron
 *   last. On someone else's list, the viewer's own score rides in that line
 *   ("You 4.5", X23). A tap opens the entry; a hold opens its quick look
 *   (O-3: `hold.openMs`, the hold haptic).
 * - **Band heads** (LST-4): the marker, the band's name light and large, and
 *   "11 · #1–11" right after it; under a filter, the count alone.
 * - **Scrubber** (left, sticky, never moving): a tap or a drag jumps the list
 *   to that rank, with a detent at each band boundary. Hidden under a filter.
 * - **Edit order** (the lock, DECISIONS 41; LST-39): handles on the right, a
 *   tap picks a row, and the bar moves it — up, down, or "Move to band…"
 *   (F2b's `BandSheet`, which also removes) — each one `reorderTierListBand`
 *   call (`moveEntry`), its rank said in the toast: "Moved to #4 ·
 *   Outstanding" with Undo, or "New #1". The handle keeps dnd-kit's
 *   hold-and-drag (SPEC 18). With nothing picked the bar is Add and Done.
 * - **Arrange** (LST-26): by rank (the bands), nearest (by distance from
 *   you), by city (a group per city), or the crowd's rating; ranks never
 *   change. **Search** and the **Filter** (J-27) narrow the rows.
 *
 * Every move's toast offers the list's Undo (`onUndo`, the server-side
 * history).
 */

// Types only: dnd-kit itself is loaded on demand (`TierBoardDnd.tsx`).
import type {
  DragEndEvent,
  DragOverEvent,
  DragStartEvent,
  UniqueIdentifier,
} from "@dnd-kit/core";
import { motion, useReducedMotion } from "motion/react";
import Image from "next/image";
import { useRouter } from "next/navigation";
import {
  createContext,
  memo,
  type PointerEvent,
  type ReactNode,
  useCallback,
  useContext,
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { ActionBar } from "@/components/app/ActionBar";
import { BottomSheet } from "@/components/app/BottomSheet";
import { EmptyState } from "@/components/app/EmptyState";
import { IconButton } from "@/components/app/IconButton";
import {
  Add,
  type AppIcon,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  Directions,
  DragHandle,
  ICON_STROKE,
  NoResults,
  Place,
} from "@/components/app/icons";
import { Link } from "@/components/app/Link";
import { dismissNotification, notify } from "@/components/app/notify";
import { BandSheet } from "@/components/app/parts/BandSheet";
import {
  BeerGlyph,
  CoffeeGlyph,
  SakeGlyph,
  SpiritGlyph,
  TeaGlyph,
  WineGlyph,
} from "@/components/app/parts/glyphs";
import {
  BAND_FILL,
  BandMarker,
  Crown,
  type Band as RankedBand,
} from "@/components/app/parts/Rank";
import { Scrubber, type ScrubberBand } from "@/components/app/parts/Scrubber";
import { formatScore } from "@/components/app/Score";
import { distanceWords } from "@/components/map/core/map-places";
import type { UserLocation } from "@/components/map/types";
import { Button } from "@/components/ui/button";
import { feedback } from "@/lib/feedback";
import { gesture, hold, spring } from "@/lib/motion";
import { cn } from "@/lib/utils";
import { useTierListActions } from "./actions";
import {
  type BandMap,
  distanceFrom,
  type EntryMove,
  filterCount,
  type ListFilter,
  matchesFilter,
  moveEntry,
  NO_FILTER,
  rankOf,
  reorderCallFor,
} from "./adapter";
import { type BoardParts, STATIC_BOARD_PARTS } from "./board-parts";
import { BAND_LABELS, BANDS, entryNoun } from "./constants";
import type { TierListItemDisplay } from "./types";
import { UnratedBandSheet } from "./UnratedBandSheet";

// =============================================================================
// Types
// =============================================================================

/**
 * How the board is ordered (LST-26): the ranking, nearest first, a group per
 * city, or the crowd's rating. Ranks never change; only the order does.
 */
export type BoardOrder = "rank" | "near" | "city" | "crowd";

/** The Arrange sheet's words for each order, and the toolbar's button. */
export const ORDER_LABELS: Readonly<Record<BoardOrder, string>> = {
  rank: "By rank",
  near: "Nearest",
  city: "By city",
  crowd: "Crowd’s rating",
};

interface TierListViewProps {
  tierListId: string;
  items: TierListItemDisplay[];
  isOwner: boolean;
  /** The list's name, for the band sheet's header. */
  listName?: string;
  /** The list's type ("place", "wine"…): the quick look's glyph, the nouns. */
  listType?: string;
  /**
   * Edit order (the lock, DECISIONS 41): picking, moving, the handles and the
   * bar. Only ever true for the owner; read-only otherwise.
   */
  arranging?: boolean;
  selectedItemId?: string;
  /** Search this list: rows whose name or where line has it. */
  query?: string;
  /** The Filter sheet's choices (J-27). */
  filter?: ListFilter;
  /** Where you are, for Nearest, Near me and the rows' distances. */
  origin?: UserLocation | null;
  order?: BoardOrder;
  /** "No … matches" offers this as its one action. */
  onClearSearch?: () => void;
  /** "No places match" (a filter) offers this as its one action. */
  onClearFilters?: () => void;
  /** An edit landed on the server (a move or a removal): Undo has work. */
  onEdited?: () => void;
  /** Step the list's history back once — a move's or a removal's toast. */
  onUndo?: () => void;
  /** Edit order's bar, with nothing picked: Add a place (LST-39). */
  onAdd?: () => void;
  /** Edit order's bar: the page's Undo and Redo (D4), after the caption. */
  arrangeTools?: ReactNode;
  /** Edit order's bar: Done. */
  onDone?: () => void;
}

/**
 * The one toast an edit raises, reused by id: a later edit replaces an
 * earlier edit's toast, so an Undo on screen only ever names the newest
 * edit — the one the server's history would take back.
 */
export const TIER_LIST_EDIT_TOAST = "tier-list-edit";

/**
 * How the board meets drag and drop: static until an owner arranges with the
 * drag module loaded (`TierBoardDnd.tsx`), so readers never fetch dnd-kit.
 */
const BoardPartsContext = createContext<BoardParts>(STATIC_BOARD_PARTS);

/** `arrayMove` from `@dnd-kit/sortable`, here so the board can stay static. */
function arrayMove<T>(array: readonly T[], from: number, to: number): T[] {
  const next = [...array];
  const [moved] = next.splice(from, 1);
  if (moved !== undefined) next.splice(to, 0, moved);
  return next;
}

/** The ranked bands, best first, as the kit's parts type them. */
const RANKED: readonly RankedBand[] = [5, 4, 3, 2, 1];
const isRanked = (band: number): band is RankedBand =>
  RANKED.includes(band as RankedBand);

const GLYPHS: Record<string, AppIcon> = {
  place: Place,
  wine: WineGlyph,
  beer: BeerGlyph,
  spirit: SpiritGlyph,
  coffee: CoffeeGlyph,
  tea: TeaGlyph,
  sake: SakeGlyph,
};

function cloneBandMap(map: BandMap): BandMap {
  const cloned: BandMap = {};
  for (const band of BANDS) {
    cloned[band] = [...(map[band] ?? [])];
  }
  return cloned;
}

function areStringArraysEqual(a: string[], b: string[]): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) {
    if (a[i] !== b[i]) return false;
  }
  return true;
}

function parseBandFromContainerId(id: unknown): number | null {
  if (typeof id !== "string" || !id.startsWith("band-")) {
    return null;
  }
  const band = Number(id.slice(5));
  return BANDS.includes(band as (typeof BANDS)[number]) ? band : null;
}

/** Search this list: the name or the where line holds the phrase. */
export function matchesQuery(
  item: TierListItemDisplay,
  query: string,
): boolean {
  const q = query.trim().toLocaleLowerCase();
  if (q === "") return true;
  return (
    item.name.toLocaleLowerCase().includes(q) ||
    item.subtitle.toLocaleLowerCase().includes(q)
  );
}

/**
 * The row's second line: "Coffee shop · Chicago", or with your distance
 * "Cocktail bar · 1.6 km" (the filtered board); on someone else's list your
 * own score after it ("You 4.5", X23).
 */
export function rowMeta(
  item: TierListItemDisplay,
  viewerIsOwner: boolean,
  meters: number | null,
): string {
  const where =
    meters === null
      ? item.subtitle
      : [item.facets?.kind ?? null, distanceWords(meters)]
          .filter((part): part is string => part !== null && part !== "")
          .join(" · ");
  const mine =
    !viewerIsOwner && item.viewerScore !== null
      ? `You ${formatScore(item.viewerScore)}`
      : "";
  return [where, mine].filter((part) => part !== "").join(" · ");
}

// =============================================================================
// One row
// =============================================================================

/** LST-2: the band-tinted rank tile that leads a row; Unrated is neutral. */
function RankTile({
  rank,
  band,
  crown,
}: {
  rank: number;
  band: number;
  crown: boolean;
}) {
  return (
    <span
      aria-hidden
      data-slot="rank-tile"
      data-band={band}
      className={cn(
        "t-head tabular relative flex size-10 shrink-0 items-center justify-center rounded-sm",
        isRanked(band)
          ? cn("text-on-band ring-1 ring-band-edge ring-inset", BAND_FILL[band])
          : "bg-raised text-ink-2",
      )}
    >
      {crown && (
        <Crown className="absolute -top-3 left-1/2 size-4 -translate-x-1/2" />
      )}
      #{rank}
    </span>
  );
}

/**
 * A hold on a row opens its quick look (O-3) and swallows the click that
 * ends it; a tap still opens the page. A move past the slop is a scroll.
 */
function useHold(onHold: () => void) {
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const start = useRef<{ x: number; y: number } | null>(null);
  const held = useRef(false);
  const cancel = useCallback(() => {
    if (timer.current !== null) clearTimeout(timer.current);
    timer.current = null;
    start.current = null;
  }, []);
  useEffect(() => cancel, [cancel]);
  return {
    onPointerDown: (event: PointerEvent) => {
      if (event.button !== 0) return;
      held.current = false;
      start.current = { x: event.clientX, y: event.clientY };
      timer.current = setTimeout(() => {
        held.current = true;
        timer.current = null;
        feedback("hold");
        onHold();
      }, hold.openMs);
    },
    onPointerMove: (event: PointerEvent) => {
      const from = start.current;
      if (from === null) return;
      if (
        Math.hypot(event.clientX - from.x, event.clientY - from.y) >
        gesture.slopPx
      )
        cancel();
    },
    onPointerUp: cancel,
    onPointerCancel: cancel,
    onClickCapture: (event: { preventDefault: () => void }) => {
      if (held.current) {
        held.current = false;
        event.preventDefault();
      }
    },
    onContextMenu: (event: { preventDefault: () => void }) => {
      event.preventDefault();
      cancel();
      if (!held.current) onHold();
    },
  };
}

interface EntryRowProps {
  item: TierListItemDisplay;
  rank: number;
  /** The row's second line (`rowMeta`). */
  meta: string;
  canEdit: boolean;
  viewerIsOwner: boolean;
  picked: boolean;
  selected: boolean;
  /** The row's place among those drawn, for the scrubber. */
  index: number;
  /** Rows roll into place (SPEC 16); false while dragging or reduced. */
  layout: boolean;
  onPick: (id: string) => void;
  onQuickLook: (id: string) => void;
}

const EntryRow = memo(function EntryRow({
  item,
  rank,
  meta,
  canEdit,
  viewerIsOwner,
  picked,
  selected,
  index,
  layout,
  onPick,
  onQuickLook,
}: EntryRowProps) {
  const { RowShell } = useContext(BoardPartsContext);
  const holdProps = useHold(() => onQuickLook(item.id));

  useEffect(() => {
    if (!selected) return;
    document
      .getElementById(item.id)
      ?.scrollIntoView({ behavior: "smooth", block: "center" });
  }, [selected, item.id]);

  const bandWord = BAND_LABELS[item.band] ?? "Unrated";
  const crown = viewerIsOwner && rank === 1 && isRanked(item.band);
  const label = [
    item.name,
    `#${rank} in ${bandWord}`,
    meta,
    item.publicRating === null ? "" : `rated ${formatScore(item.publicRating)}`,
  ]
    .filter((part) => part !== "")
    .join(", ");

  return (
    <RowShell id={item.id}>
      {(handle) => (
        <motion.div
          layout={layout ? "position" : false}
          transition={spring.snappy}
          id={item.id}
          data-slot="tier-list-entry"
          data-rank-index={index}
          aria-current={selected ? "true" : undefined}
          className={cn(
            "relative flex min-h-[64px] scroll-mt-32 items-center gap-3 bg-card pl-3 outline-none",
            !canEdit &&
              "transition-transform duration-(--ca-dur-micro) ease-standard has-[a[data-slot=link]:active]:scale-97 motion-reduce:has-[a[data-slot=link]:active]:scale-100",
            picked && "z-[1] rounded-sm ring-2 ring-act-ink ring-inset",
            selected && !picked && "ring-2 ring-ring-select ring-inset",
          )}
        >
          <RankTile rank={rank} band={item.band} crown={crown} />
          <div className="flex min-h-[64px] min-w-0 flex-1 items-center gap-1 border-line border-t py-2 pr-1 [div:first-child>div>&]:border-t-0">
            <div className="flex min-w-0 flex-1 flex-col gap-0.5">
              <span className="t-body line-clamp-2 break-words text-ink">
                {canEdit ? (
                  <button
                    type="button"
                    aria-pressed={picked}
                    aria-label={`${label}, tap to pick up`}
                    onClick={() => {
                      feedback("tick");
                      onPick(item.id);
                    }}
                    className="text-left outline-none after:absolute after:inset-0 after:content-[''] focus-visible:underline"
                  >
                    {item.name}
                  </button>
                ) : (
                  // Read-only, the whole row opens the entry; a hold peeks.
                  <Link
                    href={item.href}
                    overlay
                    underline="none"
                    aria-label={label}
                    {...holdProps}
                  >
                    {item.name}
                  </Link>
                )}
              </span>
              {meta !== "" && (
                <span className="t-cap tabular truncate text-ink-2">
                  {meta}
                </span>
              )}
            </div>
            {canEdit ? (
              <button
                type="button"
                ref={handle?.ref}
                {...handle?.props}
                // dnd-kit's attributes give the handle a role but no name.
                aria-label={`Reorder ${item.name}`}
                className="relative z-[1] flex size-11 shrink-0 cursor-grab touch-none items-center justify-center rounded-sm text-glyph outline-none focus-visible:outline-2 focus-visible:outline-act-ink"
              >
                <DragHandle
                  aria-hidden
                  strokeWidth={ICON_STROKE}
                  className="size-5 rotate-90"
                />
              </button>
            ) : (
              <ChevronRight
                aria-hidden
                strokeWidth={ICON_STROKE}
                className="mr-2 size-5 shrink-0 text-glyph"
              />
            )}
          </div>
        </motion.div>
      )}
    </RowShell>
  );
});

// =============================================================================
// Band heads and groups
// =============================================================================

/**
 * LST-4: a band's head — the marker, the name light and large, the count
 * right after it ("11 · #1–11"; under a filter, the count alone).
 */
function BandHead({
  band,
  label,
  count,
}: {
  band: number;
  label: string;
  count: string;
}) {
  return (
    <div
      data-slot="band-bar"
      data-band={band}
      className="sticky top-14 z-10 flex min-h-11 items-center gap-2.5 bg-background py-1"
    >
      {isRanked(band) ? (
        <BandMarker band={band} />
      ) : (
        <span
          aria-hidden
          className="inline-block h-5 w-1.5 shrink-0 rounded-[3px] bg-raised"
        />
      )}
      <h3 className="t-title m-0 min-w-0 font-light text-ink">{label}</h3>
      <span className="t-cap tabular shrink-0 self-end pb-1 text-ink-3">
        {count}
      </span>
    </div>
  );
}

/** Rows in one card, divided at the text (LST-2). */
const CARD = "overflow-hidden rounded-md bg-card [&>div]:gap-0";

interface BandSectionProps {
  band: number;
  itemIds: string[];
  itemMap: Map<string, TierListItemDisplay>;
  rankOffset: number;
  /** The rows drawn before this band (search and the filter applied). */
  indexOffset: number;
  /** How many of its rows are drawn. */
  shown: number;
  filtering: boolean;
  noun: (count: number) => string;
  metaOf: (item: TierListItemDisplay) => string;
  canEdit: boolean;
  viewerIsOwner: boolean;
  pickedId: string | null;
  selectedItemId?: string;
  layout: boolean;
  /** Narrowed by search or the filter: hidden rows still count for ranks. */
  visible: (item: TierListItemDisplay) => boolean;
  onPick: (id: string) => void;
  onQuickLook: (id: string) => void;
}

const BandSection = memo(function BandSection({
  band,
  itemIds,
  itemMap,
  rankOffset,
  indexOffset,
  shown,
  filtering,
  noun,
  metaOf,
  canEdit,
  viewerIsOwner,
  pickedId,
  selectedItemId,
  layout,
  visible,
  onPick,
  onQuickLook,
}: BandSectionProps) {
  const { BandList } = useContext(BoardPartsContext);
  const count = itemIds.length;
  const label = BAND_LABELS[band] ?? "Unrated";
  const from = rankOffset + 1;
  const to = rankOffset + count;
  const range =
    count === 0 ? "" : from === to ? ` · #${from}` : ` · #${from}–${to}`;
  let drawn = 0;

  return (
    <section
      aria-label={
        filtering
          ? `${label}, ${shown} ${noun(shown)}`
          : count === 0
            ? `${label}, empty`
            : from === to
              ? `${label}, #${from}, ${count} ${noun(count)}`
              : `${label}, #${from} to ${to}, ${count} ${noun(count)}`
      }
      className="flex flex-col gap-2"
    >
      <BandHead
        band={band}
        label={label}
        count={filtering ? String(shown) : `${count}${range}`}
      />
      {count === 0 ? (
        <BandList band={band} itemIds={itemIds}>
          <p className="t-cap flex min-h-11 items-center rounded-md border border-dash border-dashed px-3 text-ink-3">
            Nothing in {label} yet
          </p>
        </BandList>
      ) : (
        <div className={CARD}>
          <BandList band={band} itemIds={itemIds}>
            {itemIds.map((itemId, i) => {
              const item = itemMap.get(itemId);
              if (item === undefined || !visible(item)) return null;
              const index = indexOffset + drawn;
              drawn += 1;
              return (
                <EntryRow
                  key={itemId}
                  item={item}
                  rank={rankOffset + i + 1}
                  meta={metaOf(item)}
                  canEdit={canEdit}
                  viewerIsOwner={viewerIsOwner}
                  picked={pickedId === itemId}
                  selected={selectedItemId === itemId}
                  index={index}
                  layout={layout}
                  onPick={onPick}
                  onQuickLook={onQuickLook}
                />
              );
            })}
          </BandList>
        </div>
      )}
    </section>
  );
});

type RankedRow = { item: TierListItemDisplay; rank: number };

/** A flat run of rows (Nearest, the crowd's rating) or one city's. */
function RowGroup({
  title,
  rows,
  noun,
  metaOf,
  viewerIsOwner,
  selectedItemId,
  layout,
  onQuickLook,
  indexOffset,
}: {
  title?: string;
  rows: readonly RankedRow[];
  noun: (count: number) => string;
  metaOf: (item: TierListItemDisplay) => string;
  viewerIsOwner: boolean;
  selectedItemId?: string;
  layout: boolean;
  onQuickLook: (id: string) => void;
  indexOffset: number;
}) {
  const ignorePick = useCallback(() => undefined, []);
  const list = (
    <div className={cn(CARD, "flex flex-col")}>
      {rows.map(({ item, rank }, i) => (
        <EntryRow
          key={item.id}
          item={item}
          rank={rank}
          meta={metaOf(item)}
          canEdit={false}
          viewerIsOwner={viewerIsOwner}
          picked={false}
          selected={selectedItemId === item.id}
          index={indexOffset + i}
          layout={layout}
          onPick={ignorePick}
          onQuickLook={onQuickLook}
        />
      ))}
    </div>
  );
  if (title === undefined) return list;
  return (
    <section
      aria-label={`${title}, ${rows.length} ${noun(rows.length)}`}
      className="flex flex-col gap-2"
    >
      <div className="sticky top-14 z-10 flex min-h-11 items-center gap-2.5 bg-background py-1">
        <h3 className="t-title m-0 min-w-0 font-light text-ink">{title}</h3>
        <span className="t-cap tabular shrink-0 self-end pb-1 text-ink-3">
          {rows.length}
        </span>
      </div>
      {list}
    </section>
  );
}

// =============================================================================
// The lifted row (drag overlay)
// =============================================================================

function DragOverlayRow({
  item,
  rank,
}: {
  item: TierListItemDisplay;
  rank: number;
}) {
  return (
    <div className="flex min-h-[64px] scale-[1.03] cursor-grabbing items-center gap-3 rounded-md bg-card pl-3 shadow-pop">
      <RankTile rank={rank} band={item.band} crown={false} />
      <div className="flex min-w-0 flex-1 flex-col gap-0.5 py-2 pr-3">
        <span className="t-body line-clamp-2 text-ink">{item.name}</span>
        <span className="t-cap truncate text-ink-2">{item.subtitle}</span>
      </div>
    </div>
  );
}

// =============================================================================
// The quick look (O-3)
// =============================================================================

/**
 * A held row's quick look: where it stands, its photo, where it is, and the
 * way to its page, with Previous and Next through the rows as drawn.
 */
function QuickLook({
  rows,
  id,
  orderLabel,
  glyph,
  onChange,
}: {
  rows: readonly RankedRow[];
  id: string | null;
  orderLabel: string;
  glyph: AppIcon;
  onChange: (id: string | null) => void;
}) {
  const at = id === null ? -1 : rows.findIndex((row) => row.item.id === id);
  const row = at < 0 ? null : rows[at];
  const Glyph = glyph;
  const go = (delta: number) => {
    const next = rows[at + delta];
    if (next === undefined) return;
    feedback("tick");
    onChange(next.item.id);
  };
  const point = row?.item.location ?? null;
  return (
    <BottomSheet
      open={row !== null && row !== undefined}
      onOpenChange={(open) => {
        if (!open) onChange(null);
      }}
      title={row?.item.name ?? "Quick look"}
      hideTitle
    >
      {row !== null && row !== undefined && (
        <div className="flex flex-col gap-3 pb-2" data-slot="quick-look">
          <p className="t-cap tabular m-0 text-ink-2">
            {at + 1} of {rows.length} · {orderLabel}
          </p>
          <div className="relative flex aspect-[16/9] w-full items-center justify-center overflow-hidden rounded-md bg-raised">
            {row.item.photoUrl ? (
              <Image
                src={row.item.photoUrl}
                alt=""
                fill
                sizes="(min-width: 600px) 560px, 100vw"
                className="object-cover"
              />
            ) : (
              <Glyph
                aria-hidden
                strokeWidth={1.25}
                className="size-10 text-glyph"
              />
            )}
          </div>
          <div className="flex items-start gap-3">
            <div className="flex min-w-0 flex-1 flex-col gap-0.5">
              <h2 className="t-title m-0 break-words text-ink">
                {row.item.name}
              </h2>
              {row.item.subtitle !== "" && (
                <p className="t-cap m-0 text-ink-2">
                  {[row.item.subtitle, row.item.facets?.state ?? null]
                    .filter((part): part is string => part !== null)
                    .join(", ")}
                </p>
              )}
            </div>
            <RankTile rank={row.rank} band={row.item.band} crown={false} />
          </div>
          <p className="t-cap m-0 text-ink-2">
            #{row.rank} · {BAND_LABELS[row.item.band] ?? "Unrated"}
          </p>
          <div className="flex items-center gap-2">
            {point !== null && (
              <Button variant="outline" asChild className="flex-1">
                <a
                  href={`https://www.google.com/maps/dir/?api=1&destination=${point.latitude},${point.longitude}`}
                  target="_blank"
                  rel="noreferrer"
                >
                  <Directions aria-hidden strokeWidth={ICON_STROKE} />
                  Directions
                </a>
              </Button>
            )}
          </div>
          <div className="flex items-center gap-2">
            <IconButton
              variant="outline"
              aria-label="Previous place"
              disabled={at <= 0}
              onClick={() => go(-1)}
            >
              <ChevronLeft />
            </IconButton>
            <Button asChild className="min-w-0 flex-1">
              <Link href={row.item.href} underline="none">
                Open page
              </Link>
            </Button>
            <IconButton
              variant="outline"
              aria-label="Next place"
              disabled={at >= rows.length - 1}
              onClick={() => go(1)}
            >
              <ChevronRight />
            </IconButton>
          </div>
        </div>
      )}
    </BottomSheet>
  );
}

// =============================================================================
// Main TierListView
// =============================================================================

export function TierListView({
  tierListId,
  items,
  isOwner,
  listName = "",
  listType = "place",
  arranging = false,
  selectedItemId,
  query = "",
  filter = NO_FILTER,
  origin = null,
  order = "rank",
  onClearSearch,
  onClearFilters,
  onEdited,
  onUndo,
  onAdd,
  arrangeTools,
  onDone,
}: TierListViewProps) {
  const dndId = useId();
  const router = useRouter();
  const reduceMotion = useReducedMotion() ?? false;
  const { removeItemFromTierListAction, reorderBandAction } =
    useTierListActions();
  const canEdit = isOwner && arranging;
  const glyph = GLYPHS[listType] ?? Place;
  const noun = useCallback(
    (count: number) => entryNoun(listType, count),
    [listType],
  );
  // Read by the async tails below, which outlive the render they began in.
  const onEditedRef = useRef(onEdited);
  onEditedRef.current = onEdited;
  const onUndoRef = useRef(onUndo);
  onUndoRef.current = onUndo;

  const { initialBandMap, itemMap } = useMemo(() => {
    const map = new Map<string, TierListItemDisplay>();
    const bands: BandMap = {};
    for (const band of BANDS) bands[band] = [];
    for (const item of items) {
      map.set(item.id, item);
      bands[item.band]?.push(item.id);
    }
    return { initialBandMap: bands, itemMap: map };
  }, [items]);

  const [bandMap, setBandMap] = useState<BandMap>(initialBandMap);
  const [activeId, setActiveId] = useState<UniqueIdentifier | null>(null);
  const activeIdRef = useRef(activeId);
  activeIdRef.current = activeId;
  const [pickedId, setPickedId] = useState<string | null>(null);
  const [bandSheetOpen, setBandSheetOpen] = useState(false);
  /** One move at a time: the next is computed from the board this one left. */
  const movingRef = useRef(false);

  // The server's board replaces the optimistic one when it lands — never
  // mid-drag (activeId is read through its ref, so drag-end's own reset
  // does not fire this and snap the row back).
  useLayoutEffect(() => {
    if (activeIdRef.current === null) {
      setBandMap(initialBandMap);
    }
  }, [initialBandMap]);

  // Leaving Arrange drops the pick.
  useEffect(() => {
    if (!canEdit) {
      setPickedId(null);
      setBandSheetOpen(false);
    }
  }, [canEdit]);

  // dnd-kit, for an owner only, fetched after the board is up: until it
  // arrives (and whenever not arranging) the board is static.
  const [dndParts, setDndParts] = useState<BoardParts | null>(null);
  useEffect(() => {
    if (!isOwner || dndParts !== null) return;
    let live = true;
    void import("./TierBoardDnd").then((mod) => {
      if (live) setDndParts(mod.DND_BOARD_PARTS);
    });
    return () => {
      live = false;
    };
  }, [isOwner, dndParts]);
  const parts = canEdit && dndParts !== null ? dndParts : STATIC_BOARD_PARTS;

  const bandMapRef = useRef(bandMap);
  bandMapRef.current = bandMap;
  const initialBandMapRef = useRef(initialBandMap);
  initialBandMapRef.current = initialBandMap;
  const dragInitialBandMapRef = useRef<BandMap | null>(null);
  const isMountedRef = useRef(true);
  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
    };
  }, []);

  const findBandForItem = useCallback((id: UniqueIdentifier): number | null => {
    const map = bandMapRef.current;
    const str = String(id);
    for (const band of BANDS) {
      if (map[band]?.includes(str)) return band;
    }
    return null;
  }, []);

  const dragSourceBandRef = useRef<number | null>(null);

  const handleDragStart = useCallback(
    (event: DragStartEvent) => {
      if (!canEdit) return;
      feedback("medium");
      setActiveId(event.active.id);
      setPickedId(String(event.active.id));
      dragInitialBandMapRef.current = cloneBandMap(bandMapRef.current);
      dragSourceBandRef.current = findBandForItem(event.active.id);
    },
    [findBandForItem, canEdit],
  );

  const handleDragOver = useCallback(
    (event: DragOverEvent) => {
      if (!canEdit) return;
      const { active, over } = event;
      if (!over) return;
      const overContainerId = over.data.current?.sortable?.containerId;
      const activeBand = findBandForItem(active.id);
      const overBand =
        parseBandFromContainerId(overContainerId) ??
        parseBandFromContainerId(over.id) ??
        findBandForItem(over.id);
      if (activeBand === null || overBand === null) return;
      // Same-band reordering is SortableContext's transforms until the drop;
      // an arrayMove here loops (React #185).
      if (activeBand === overBand) return;
      const moving = String(active.id);
      setBandMap((prev) => {
        const prevSource = prev[activeBand] ?? [];
        const prevDest = prev[overBand] ?? [];
        const source = prevSource.filter((id) => id !== moving);
        const dest = prevDest.filter((id) => id !== moving);
        const overIndex = dest.indexOf(String(over.id));
        dest.splice(overIndex >= 0 ? overIndex : dest.length, 0, moving);
        if (
          areStringArraysEqual(source, prevSource) &&
          areStringArraysEqual(dest, prevDest)
        ) {
          return prev;
        }
        return { ...prev, [activeBand]: source, [overBand]: dest };
      });
    },
    [findBandForItem, canEdit],
  );

  const persist = useCallback(
    async (
      call: { band: number; orderedIds: string[] },
      rollback: BandMap,
      toast: string | null,
    ) => {
      const result = await reorderBandAction(call, tierListId);
      if (!isMountedRef.current) return;
      if (!result.success) {
        setBandMap(rollback);
        feedback("refuse");
        notify(result.error ?? "Couldn't move it just now.", {
          tone: "error",
        });
        return;
      }
      onEditedRef.current?.();
      if (toast === null) {
        // The move is now the top of the history: an earlier edit's toast
        // would take back this move instead of what it names.
        dismissNotification(TIER_LIST_EDIT_TOAST);
      } else {
        notify(toast, {
          id: TIER_LIST_EDIT_TOAST,
          ...(onUndoRef.current === undefined
            ? {}
            : { undo: () => onUndoRef.current?.() }),
        });
      }
      router.refresh();
    },
    [reorderBandAction, router, tierListId],
  );

  const handleDragEnd = useCallback(
    (event: DragEndEvent) => {
      const preDragMap = dragInitialBandMapRef.current;
      dragInitialBandMapRef.current = null;
      setActiveId(null);
      if (!canEdit) {
        dragSourceBandRef.current = null;
        return;
      }
      const { active, over } = event;
      const sourceBand = dragSourceBandRef.current;
      dragSourceBandRef.current = null;
      if (!over || sourceBand === null) {
        setBandMap(cloneBandMap(preDragMap ?? initialBandMapRef.current));
        return;
      }
      const map = bandMapRef.current;
      const destBand =
        parseBandFromContainerId(over.data.current?.sortable?.containerId) ??
        parseBandFromContainerId(over.id) ??
        findBandForItem(active.id);
      if (destBand === null) {
        setBandMap(cloneBandMap(preDragMap ?? initialBandMapRef.current));
        return;
      }

      const moving = String(active.id);
      const destItems = map[destBand] ?? [];
      const activeIndex = destItems.indexOf(moving);
      let overIndex = destItems.indexOf(String(over.id));
      let finalMap: BandMap = map;

      if (sourceBand !== destBand && activeIndex < 0) {
        const nextDest = [...destItems];
        nextDest.splice(
          overIndex >= 0 ? overIndex : nextDest.length,
          0,
          moving,
        );
        finalMap = {
          ...map,
          [sourceBand]: (map[sourceBand] ?? []).filter((id) => id !== moving),
          [destBand]: nextDest,
        };
        setBandMap(finalMap);
      } else {
        if (overIndex < 0 && String(over.id).startsWith("band-")) {
          overIndex = destItems.length - 1;
        }
        if (activeIndex >= 0 && overIndex >= 0 && activeIndex !== overIndex) {
          finalMap = {
            ...map,
            [destBand]: arrayMove(destItems, activeIndex, overIndex),
          };
          setBandMap(finalMap);
        }
      }

      const beforeMap = preDragMap ?? map;
      const call = reorderCallFor(beforeMap, finalMap, sourceBand, destBand);
      if (call === null) return;
      feedback("tick");
      void persist(call, cloneBandMap(beforeMap), null);
    },
    [canEdit, findBandForItem, persist],
  );

  const handleDragCancel = useCallback(() => {
    setActiveId(null);
    dragSourceBandRef.current = null;
    setBandMap(
      cloneBandMap(dragInitialBandMapRef.current ?? initialBandMapRef.current),
    );
    dragInitialBandMapRef.current = null;
  }, []);

  /**
   * One dock move (SPEC 16, 17): optimistic, rolled back on a refusal, its
   * rank computed once by `moveEntry` and said in the toast.
   */
  const applyMove = useCallback(
    async (id: string, move: EntryMove) => {
      if (!canEdit || movingRef.current) return;
      const before = bandMapRef.current;
      const next = moveEntry(before, id, move);
      if (next === null) {
        feedback("refuse");
        return;
      }
      movingRef.current = true;
      const name = itemMap.get(id)?.name ?? "";
      const crowned = next.rank === 1 && isOwner;
      feedback(crowned ? "success" : "tick");
      setBandMap(next.after);
      await persist(
        next.call,
        cloneBandMap(before),
        // LST-44 / WALK-19: the board's words, the rank first.
        crowned
          ? `New #1 · ${name}`
          : `Moved to #${next.rank} · ${BAND_LABELS[next.band]}`,
      );
      movingRef.current = false;
    },
    [canEdit, isOwner, itemMap, persist],
  );

  /**
   * Remove without asking (KIT § 4: reversible, so a toast with Undo).
   * Optimistic, rolled back on a refusal.
   */
  const handleRemove = useCallback(
    async (itemId: string) => {
      if (!canEdit) return;
      const name = itemMap.get(itemId)?.name ?? "";
      const rollbackMap = cloneBandMap(bandMapRef.current);
      setPickedId(null);
      setBandMap((prev) => {
        const next = { ...prev };
        for (const band of BANDS) {
          const ids = next[band];
          if (ids?.includes(itemId)) {
            next[band] = ids.filter((id) => id !== itemId);
            break;
          }
        }
        return next;
      });
      const result = await removeItemFromTierListAction(itemId, tierListId);
      if (!isMountedRef.current) return;
      if (result.success) {
        onEditedRef.current?.();
        notify(`Removed ${name}`, {
          id: TIER_LIST_EDIT_TOAST,
          ...(onUndoRef.current === undefined
            ? {}
            : { undo: () => onUndoRef.current?.() }),
        });
        router.refresh();
      } else {
        setBandMap(rollbackMap);
        feedback("refuse");
        notify(result.error ?? "Couldn't remove it just now.", {
          tone: "error",
        });
      }
    },
    [canEdit, itemMap, tierListId, router, removeItemFromTierListAction],
  );

  const handlePick = useCallback((id: string) => {
    setPickedId((current) => (current === id ? null : id));
  }, []);

  // ---------------------------------------------------------------------------
  // What is drawn
  // ---------------------------------------------------------------------------

  const [quickLookId, setQuickLookId] = useState<string | null>(null);
  const filtered = filterCount(filter) > 0;
  const filtering = !canEdit && (query.trim() !== "" || filtered);
  const visible = useCallback(
    (item: TierListItemDisplay) =>
      canEdit ||
      (matchesFilter(item, filter, origin) && matchesQuery(item, query)),
    [canEdit, filter, origin, query],
  );
  // Your distance rides in each row once you have asked for it: Nearest, or
  // a Near me filter (the filtered board's "Cocktail bar · 1.6 km").
  const showDistance =
    origin !== null && !canEdit && (order === "near" || filter.near !== null);
  const metaOf = useCallback(
    (item: TierListItemDisplay) =>
      rowMeta(item, isOwner, showDistance ? distanceFrom(item, origin) : null),
    [isOwner, origin, showDistance],
  );

  const sections = useMemo(() => {
    let rankOffset = 0;
    let indexOffset = 0;
    return BANDS.map((band) => {
      const ids = bandMap[band] ?? [];
      const shown = ids.filter((id) => {
        const item = itemMap.get(id);
        return item !== undefined && visible(item);
      }).length;
      const section = { band, ids, rankOffset, indexOffset, shown };
      rankOffset += ids.length;
      indexOffset += shown;
      return section;
    });
  }, [bandMap, itemMap, visible]);

  const drawnTotal = sections.reduce((n, s) => n + s.shown, 0);
  const scrubberBands: ScrubberBand[] = sections
    .filter((s): s is typeof s & { band: RankedBand } => isRanked(s.band))
    .map((s) => ({ band: s.band, count: s.shown }));

  /** Every row as drawn, in order, with its rank: the quick look walks it. */
  const rankedRows = useMemo((): RankedRow[] => {
    const ranked = BANDS.flatMap((band) => bandMap[band] ?? []);
    const rows = ranked
      .map((id, i) => ({ item: itemMap.get(id), rank: i + 1 }))
      .filter(
        (row): row is RankedRow => row.item !== undefined && visible(row.item),
      );
    if (canEdit) return rows;
    switch (order) {
      case "crowd":
        return rows.sort(
          (a, b) =>
            (b.item.publicRating ?? -1) - (a.item.publicRating ?? -1) ||
            a.rank - b.rank,
        );
      case "near":
        return rows.sort(
          (a, b) =>
            (distanceFrom(a.item, origin) ?? Number.POSITIVE_INFINITY) -
              (distanceFrom(b.item, origin) ?? Number.POSITIVE_INFINITY) ||
            a.rank - b.rank,
        );
      case "city":
        return rows.sort(
          (a, b) =>
            cityOf(a.item).localeCompare(cityOf(b.item)) || a.rank - b.rank,
        );
      default:
        return rows;
    }
  }, [bandMap, canEdit, itemMap, order, origin, visible]);

  // The scrubber's thumb follows the first row on screen.
  const boardRef = useRef<HTMLDivElement>(null);
  const [topIndex, setTopIndex] = useState(0);
  useEffect(() => {
    let frame = 0;
    const onScroll = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        const rows =
          boardRef.current?.querySelectorAll<HTMLElement>("[data-rank-index]");
        if (rows === undefined) return;
        const first = Array.from(rows).find(
          (row) => row.getBoundingClientRect().bottom > 120,
        );
        if (first !== undefined) {
          setTopIndex(Number(first.dataset.rankIndex ?? 0));
        }
      });
    };
    document.addEventListener("scroll", onScroll, {
      capture: true,
      passive: true,
    });
    return () => {
      cancelAnimationFrame(frame);
      document.removeEventListener("scroll", onScroll, { capture: true });
    };
  }, []);

  const jumpTo = useCallback((index: number) => {
    setTopIndex(index);
    boardRef.current
      ?.querySelector<HTMLElement>(`[data-rank-index="${index}"]`)
      ?.scrollIntoView({ block: "start" });
  }, []);

  const layout = !reduceMotion && activeId === null;
  const activeItem = activeId ? itemMap.get(String(activeId)) : null;
  const picked = pickedId === null ? null : (itemMap.get(pickedId) ?? null);
  const pickedRank = pickedId === null ? null : rankOf(bandMap, pickedId);
  const pickedBand =
    pickedId === null
      ? null
      : (BANDS.find((band) => bandMap[band]?.includes(pickedId)) ?? null);

  const quickLook = (
    <QuickLook
      rows={rankedRows}
      id={quickLookId}
      orderLabel={ORDER_LABELS[order]}
      glyph={glyph}
      onChange={setQuickLookId}
    />
  );
  const footer = (
    <p className="t-cap tabular m-0 py-2 text-center text-ink-3">
      {filtering
        ? `${drawnTotal} of ${items.length} ${noun(items.length)}`
        : `${items.length} ${noun(items.length)}`}
      {showDistance ? " · distances from you" : ""}
    </p>
  );

  if (filtering && drawnTotal === 0) {
    return (
      <NoMatch
        query={query}
        filtered={filtered}
        noun={noun}
        onClearSearch={onClearSearch}
        onClearFilters={onClearFilters}
      />
    );
  }

  // ---------------------------------------------------------------------------
  // Nearest, by city, the crowd's rating: rows out of band order, ranks kept
  // ---------------------------------------------------------------------------

  if (order !== "rank" && !canEdit) {
    const groups =
      order === "city"
        ? Array.from(
            rankedRows.reduce((map, row) => {
              const city = cityOf(row.item);
              map.set(city, [...(map.get(city) ?? []), row]);
              return map;
            }, new Map<string, RankedRow[]>()),
          )
        : [[undefined, rankedRows] as const];
    let offset = 0;
    return (
      <div data-slot="tier-board" className="flex flex-col gap-4">
        {groups.map(([title, rows]) => {
          const indexOffset = offset;
          offset += rows.length;
          return (
            <RowGroup
              key={title ?? "all"}
              {...(title === undefined
                ? {}
                : { title: title === "" ? "Somewhere else" : title })}
              rows={rows}
              noun={noun}
              metaOf={metaOf}
              viewerIsOwner={isOwner}
              {...(selectedItemId === undefined ? {} : { selectedItemId })}
              layout={layout}
              onQuickLook={setQuickLookId}
              indexOffset={indexOffset}
            />
          );
        })}
        {footer}
        {quickLook}
      </div>
    );
  }

  return (
    <BoardPartsContext.Provider value={parts}>
      <parts.Board
        id={dndId}
        overlay={
          activeItem ? (
            <DragOverlayRow
              item={activeItem}
              rank={rankOf(bandMap, activeItem.id) ?? 0}
            />
          ) : null
        }
        onDragStart={handleDragStart}
        onDragOver={handleDragOver}
        onDragEnd={handleDragEnd}
        onDragCancel={handleDragCancel}
      >
        <div ref={boardRef} data-slot="tier-board" className="flex gap-1">
          {/* DECISIONS 38: the scrubber on the left, never moving; under a
              filter there is too little to scrub (the filtered board). */}
          {!filtering && (
            <div className="sticky top-16 h-[min(68dvh,600px)] shrink-0 self-start">
              <Scrubber
                bands={scrubberBands}
                aria-label="Move through the list"
                value={Math.min(topIndex, Math.max(0, drawnTotal - 1))}
                onValueChange={jumpTo}
                className="h-full"
              />
            </div>
          )}
          <div className="flex min-w-0 flex-1 flex-col gap-4">
            {sections.map((section) =>
              // Bands never collapse; under a filter, only bands with rows.
              (!isRanked(section.band) && section.ids.length === 0) ||
              (filtering && section.shown === 0) ? null : (
                <BandSection
                  key={section.band}
                  band={section.band}
                  itemIds={section.ids}
                  itemMap={itemMap}
                  rankOffset={section.rankOffset}
                  indexOffset={section.indexOffset}
                  shown={section.shown}
                  filtering={filtering}
                  noun={noun}
                  metaOf={metaOf}
                  canEdit={canEdit}
                  viewerIsOwner={isOwner}
                  pickedId={pickedId}
                  {...(selectedItemId === undefined ? {} : { selectedItemId })}
                  layout={layout}
                  visible={visible}
                  onPick={handlePick}
                  onQuickLook={setQuickLookId}
                />
              ),
            )}
            {footer}
          </div>
        </div>

        {canEdit && (
          // LST-39 / LST-40: an opaque bar. Nothing picked: the caption, Add
          // and Done. A row picked: where it stands, and the ways to move it.
          <ActionBar
            role="region"
            aria-label="Rearranging"
            className="mt-3 flex-col items-stretch gap-2"
          >
            <div className="flex min-h-11 items-center gap-1">
              <p
                className="t-cap tabular m-0 min-w-0 flex-1 truncate px-1 text-ink-2"
                aria-live="polite"
              >
                {picked !== null && pickedRank !== null && pickedBand !== null
                  ? `#${pickedRank} · ${picked.name} · ${BAND_LABELS[pickedBand]}`
                  : `Drag ≡ or tap a ${noun(1)} to move it`}
              </p>
              {arrangeTools}
            </div>
            <div className="flex items-center gap-2">
              {picked === null ? (
                onAdd !== undefined && (
                  <Button
                    variant="outline"
                    className="min-w-0 flex-1"
                    onClick={onAdd}
                  >
                    <Add aria-hidden strokeWidth={ICON_STROKE} />
                    Add a {noun(1)}
                  </Button>
                )
              ) : (
                <>
                  <IconButton
                    variant="outline"
                    aria-label="Move up"
                    onClick={() =>
                      pickedId && void applyMove(pickedId, { kind: "up" })
                    }
                  >
                    <ChevronUp />
                  </IconButton>
                  <IconButton
                    variant="outline"
                    aria-label="Move down"
                    onClick={() =>
                      pickedId && void applyMove(pickedId, { kind: "down" })
                    }
                  >
                    <ChevronDown />
                  </IconButton>
                  <Button
                    variant="outline"
                    className="min-w-0 flex-1"
                    onClick={() => setBandSheetOpen(true)}
                  >
                    Move to band…
                  </Button>
                </>
              )}
              <Button
                className={cn(picked === null ? "min-w-0 flex-1" : "px-5")}
                onClick={onDone}
              >
                Done
              </Button>
            </div>
          </ActionBar>
        )}

        {picked !== null &&
          pickedRank !== null &&
          pickedBand !== null &&
          isRanked(pickedBand) && (
            <BandSheet
              open={bandSheetOpen}
              onOpenChange={setBandSheetOpen}
              subject={picked.name}
              rank={pickedRank}
              band={pickedBand}
              listName={listName}
              counts={Object.fromEntries(
                RANKED.map((band) => [band, bandMap[band]?.length ?? 0]),
              )}
              onChoose={(band) => {
                setBandSheetOpen(false);
                void applyMove(picked.id, { kind: "band", band });
              }}
              onRemove={() => {
                setBandSheetOpen(false);
                void handleRemove(picked.id);
              }}
            />
          )}
        {picked !== null &&
          pickedRank !== null &&
          pickedBand !== null &&
          !isRanked(pickedBand) && (
            <UnratedBandSheet
              open={bandSheetOpen}
              onOpenChange={setBandSheetOpen}
              subject={picked.name}
              rank={pickedRank}
              listName={listName}
              counts={Object.fromEntries(
                RANKED.map((band) => [band, bandMap[band]?.length ?? 0]),
              )}
              onChoose={(band) => {
                setBandSheetOpen(false);
                void applyMove(picked.id, { kind: "band", band });
              }}
              onRemove={() => {
                setBandSheetOpen(false);
                void handleRemove(picked.id);
              }}
            />
          )}
        {quickLook}
      </parts.Board>
    </BoardPartsContext.Provider>
  );
}

/** A row's city for "By city"; a place with none sorts last. */
const cityOf = (item: TierListItemDisplay): string =>
  item.facets?.city ?? item.facets?.country ?? "";

/**
 * KIT § 4 / RSH-22: nothing drawn. Under a filter, "No places match" and
 * Clear filters; for a search alone, "No place matches “q”" and Clear search.
 */
function NoMatch({
  query,
  filtered,
  noun,
  onClearSearch,
  onClearFilters,
}: {
  query: string;
  filtered: boolean;
  noun: (count: number) => string;
  onClearSearch?: (() => void) | undefined;
  onClearFilters?: (() => void) | undefined;
}) {
  const q = query.trim();
  const byFilter = filtered || q === "";
  const onClear = byFilter ? onClearFilters : onClearSearch;
  return (
    <EmptyState
      illustration={
        <span className="flex size-24 items-center justify-center rounded-full bg-card">
          <NoResults
            aria-hidden
            strokeWidth={ICON_STROKE}
            className="size-9 text-glyph"
          />
        </span>
      }
      title={byFilter ? `No ${noun(2)} match` : `No ${noun(1)} matches “${q}”`}
      action={
        onClear === undefined ? undefined : (
          <Button variant="outline" onClick={onClear}>
            {byFilter ? "Clear filters" : "Clear search"}
          </Button>
        )
      }
    />
  );
}
