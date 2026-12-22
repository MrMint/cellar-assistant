"use client";

import { type Units, useUnits } from "@/components/user/units";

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
  Announcements,
  DragEndEvent,
  DragOverEvent,
  DragStartEvent,
  UniqueIdentifier,
} from "@dnd-kit/core";
import { motion, useReducedMotion } from "motion/react";
import Image from "next/image";
import { useRouter } from "next/navigation";
import { Dialog as DialogPrimitive } from "radix-ui";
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
import { useMutation, useQuery } from "urql";
import { ActionBar } from "@/components/app/ActionBar";
import { EmptyState } from "@/components/app/EmptyState";
import { IconButton } from "@/components/app/IconButton";
import {
  Add,
  type AppIcon,
  Camera,
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  Directions,
  ICON_STROKE,
  NoResults,
  People,
  Place,
} from "@/components/app/icons";
import { Link } from "@/components/app/Link";
import { dismissNotification, notify } from "@/components/app/notify";
import { isTyping } from "@/components/app/overlays/app-keys";
import { GlassDisc } from "@/components/app/overlays/GlassDisc";
import { useOverlayLayer } from "@/components/app/overlays/layers";
import type { ListRowProps } from "@/components/app/overlays/list-selection";
import { BandSheet } from "@/components/app/parts/BandSheet";
import {
  BeerGlyph,
  CoffeeGlyph,
  SakeGlyph,
  SpiritGlyph,
  TeaGlyph,
  WineGlyph,
} from "@/components/app/parts/glyphs";
import { Heart } from "@/components/app/parts/Heart";
import {
  BAND_FILL,
  BandMarker,
  Crown,
  type Band as RankedBand,
} from "@/components/app/parts/Rank";
import {
  Scrubber,
  type ScrubberBand,
  SHORT_RAIL_TOP,
} from "@/components/app/parts/Scrubber";
import { formatScore } from "@/components/app/Score";
import { useReturnFocus } from "@/components/app/useReturnFocus";
import { distanceWords } from "@/components/map/core/map-places";
import { RecordPlaceInteractionMutation } from "@/components/map/queries";
import type { UserLocation } from "@/components/map/types";
import { Button } from "@/components/ui/button";
import { refreshPages } from "@/hooks/useBackgroundRefresh";
import { ActorErrorFieldsFragment } from "@/lib/api/errors";
import { graphql } from "@/lib/api/graphql";
import { SetFavoriteMutation } from "@/lib/api/items";
import { unwrapResult } from "@/lib/api/result";
import { feedback } from "@/lib/feedback";
import { gesture, hold, spring } from "@/lib/motion";
import { cn } from "@/lib/utils";
import { useTierListActions } from "./actions";
import {
  type BandMap,
  distanceFrom,
  type EntryMove,
  filterCount,
  hrefPath,
  type ListFilter,
  matchesFilter,
  moveEntry,
  NO_FILTER,
  rankOf,
  reorderCallFor,
} from "./adapter";
import {
  type BoardParts,
  isIndexBand,
  STATIC_BOARD_PARTS,
} from "./board-parts";
import { BAND_LABELS, BANDS, entryNoun } from "./constants";
import { undoToastOptions } from "./history";
import { keepRowInView } from "./keep-in-view";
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
  crowd: "Everyone’s rating",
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
  /**
   * F-236: the place `origin` is, when it is a place picked instead of
   * where you are ("Pick a place instead"); the footer names it.
   */
  originName?: string;
  order?: BoardOrder;
  /** "No … matches" offers this as its one action. */
  onClearSearch?: () => void;
  /** "No places match" (a filter) offers this as its one action. */
  onClearFilters?: () => void;
  /**
   * An edit landed on the server (a move or a removal), with its `seq` when
   * it recorded one: Undo has work.
   */
  onEdited?: (seq: number | null) => void;
  /**
   * Step the list's history back once — a move's or a removal's toast, which
   * names its own edit's `seq` (`expectedSeq`).
   */
  onUndo?: (seq?: number) => void;
  /** Edit order's bar, with nothing picked: Add a place (LST-39). */
  onAdd?: () => void;
  /** Edit order's bar: the page's Undo and Redo (D4), after the caption. */
  arrangeTools?: ReactNode;
  /** Edit order's bar: Done. */
  onDone?: () => void;
  /**
   * From `md` (Lists-desktop): the band index beside the rows in place of
   * the scrubber, the page's toolbar in place of the edit bar, the rows'
   * selection (J/K, the 440 pane) and ⌘-click picks for Compare.
   */
  desktop?: TierListDesk;
}

/** A row as drawn, with its rank on the list (FR-26). */
export type RankedRow = { item: TierListItemDisplay; rank: number };

/** What the desktop page hands the board (DSB-54, DSB-68). */
export type TierListDesk = {
  /** The toolbar and its notes, at the top of the rows column (Lists-desktop: inside "Ranked"). */
  head?: ReactNode;
  /**
   * What stands where the rows were when nothing matches (F-266: the band
   * index stays beside it). Left out, the board's own no-match state.
   */
  noMatch?: ReactNode;
  /** The shared selection's row props (MC-sel): its ring and J/K's scroll. */
  rowProps: (id: string) => ListRowProps;
  /** The rows ⌘-click has picked for Compare (O-10). */
  picks: ReadonlySet<string>;
  /** ⌘-click (Ctrl elsewhere) on a row: pick it, or put it back. */
  onPickRow: (id: string) => void;
  /** The rows as drawn, in order: what J/K walks and Compare ranks. */
  onRows: (rows: readonly RankedRow[]) => void;
  /** DESK-11: the index jumped to a band; its first row, to select. */
  onJump?: (id: string) => void;
  /** DESK-18: no column beside the rows, so they take its room. */
  wide?: boolean;
};

/** Set from `md`: the rows draw the desktop's selection, hover and picks. */
const DeskContext = createContext<TierListDesk | null>(null);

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
  if (typeof id !== "string") return null;
  const digits = /^(?:band|index)-(\d)$/.exec(id)?.[1];
  if (digits === undefined) return null;
  const band = Number(digits);
  return BANDS.includes(band as (typeof BANDS)[number]) ? band : null;
}

/**
 * The board once `id` lands on `overId` in `band`: at that row's place, or
 * last when it is over the band itself. The same map when nothing moves.
 */
export function dropOn(
  map: BandMap,
  id: string,
  overId: string,
  band: number,
): BandMap {
  const dest = map[band] ?? [];
  const from = dest.indexOf(id);
  const over = dest.indexOf(overId);
  if (from >= 0) {
    const to = over >= 0 ? over : dest.length - 1;
    return to === from ? map : { ...map, [band]: arrayMove(dest, from, to) };
  }
  const next: BandMap = {};
  for (const b of BANDS) next[b] = (map[b] ?? []).filter((x) => x !== id);
  next[band]?.splice(over >= 0 ? over : dest.length, 0, id);
  return next;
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
  units: Units = "km",
): string {
  const where =
    meters === null
      ? item.subtitle
      : [item.facets?.kind ?? null, distanceWords(meters, units)]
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

/**
 * The kind's glyph a row without a photo shows, the quick look's own set.
 * Provided by the board, so a row needs no `listType` prop.
 */
const RowGlyphContext = createContext<AppIcon>(Place);

/**
 * LST-2: a row leads with its item's picture (the old app's, by the owner's
 * ask), or the kind's glyph on raised without one. The rank rides on it as a
 * small badge in its band's fill with a card-coloured edge, so "#n" reads on
 * any photo; Unrated is neutral. The owner's #1 keeps its crown.
 */
function RankTile({
  rank,
  band,
  crown,
  photoUrl,
}: {
  rank: number;
  band: number;
  crown: boolean;
  photoUrl?: string | null;
}) {
  const Glyph = useContext(RowGlyphContext);
  // R-135: a picture that doesn't load is no picture.
  const [failedUrl, setFailedUrl] = useState<string | null>(null);
  return (
    <span
      aria-hidden
      data-slot="rank-tile"
      data-band={band}
      className="relative flex size-12 shrink-0"
    >
      <span
        data-slot="row-photo"
        className="relative flex size-12 items-center justify-center overflow-hidden rounded-sm bg-raised"
      >
        {photoUrl && photoUrl !== failedUrl ? (
          <Image
            key={photoUrl}
            src={photoUrl}
            onError={() => setFailedUrl(photoUrl)}
            alt=""
            fill
            sizes="48px"
            className="object-cover"
          />
        ) : (
          <Glyph
            aria-hidden
            data-slot="row-glyph"
            strokeWidth={1.5}
            className="size-6 text-glyph"
          />
        )}
      </span>
      {crown && (
        <Crown className="absolute -top-2 left-1/2 size-4 -translate-x-1/2 drop-shadow-[0_1px_1px_rgb(0_0_0/0.6)]" />
      )}
      <span
        data-slot="rank-badge"
        className={cn(
          "t-micro tabular absolute -right-1.5 -bottom-1.5 flex h-5 min-w-5 items-center justify-center rounded-xs px-1 outline-2 outline-card",
          isRanked(band)
            ? cn(
                "text-on-band ring-1 ring-band-edge ring-inset",
                BAND_FILL[band],
              )
            : "bg-raised text-ink-2 ring-1 ring-edge-2 ring-inset",
        )}
      >
        #{rank}
      </span>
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
  const desk = useContext(DeskContext);
  const holdProps = useHold(() => onQuickLook(item.id));
  // Lists-desktop: the shared selection (its ring, J/K's scroll) and ⌘-click
  // picks for Compare, on the reading rows only; Edit order picks its own.
  const selection = desk !== null && !canEdit ? desk.rowProps(item.id) : null;
  const comparePicked = desk !== null && !canEdit && desk.picks.has(item.id);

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
    // F-284: the check is a glyph; the pick is said in words too.
    comparePicked ? "picked to compare" : "",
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
          ref={selection?.ref}
          data-slot="tier-list-entry"
          data-rank-index={index}
          data-selected={selection?.["data-selected"]}
          data-compare={comparePicked ? "" : undefined}
          aria-current={selected ? "true" : undefined}
          className={cn(
            "relative flex min-h-[64px] scroll-mt-32 items-center gap-3 bg-card pl-3 outline-none",
            // ranked-hover: a pointer over a row gives it the raised fill.
            desk !== null && "hover:bg-raised",
            // pane: the selected row is ringed in ink; a Compare pick is sel.
            selection?.["data-selected"] !== undefined &&
              "z-[1] ring-2 ring-ink ring-inset",
            comparePicked && "z-[1] bg-sel ring-1 ring-ink ring-inset",
            !canEdit &&
              "transition-transform duration-(--ca-dur-micro) ease-standard has-[a[data-slot=link]:active]:scale-97 motion-reduce:has-[a[data-slot=link]:active]:scale-100",
            // F-91: the picked row is the board's sel fill with an ink ring.
            picked && "z-[1] rounded-sm bg-sel ring-1 ring-ink ring-inset",
            selected && !picked && "ring-2 ring-ring-select ring-inset",
          )}
        >
          <RankTile
            rank={rank}
            band={item.band}
            crown={crown}
            photoUrl={item.photoUrl}
          />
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
                    onClick={(event) => {
                      if (desk === null) return;
                      // ⌘-click picks the row for Compare; a click opens it.
                      if (event.metaKey || event.ctrlKey) {
                        event.preventDefault();
                        desk.onPickRow(item.id);
                        return;
                      }
                      selection?.onClick();
                    }}
                    onKeyDown={(event) => {
                      // F-224: Space on a focused row is the list's (open
                      // its pane), not the link's page scroll. Enter stays
                      // the link's: it opens the page (FR-2).
                      if (
                        selection === null ||
                        event.key !== " " ||
                        event.metaKey ||
                        event.ctrlKey ||
                        event.altKey ||
                        event.shiftKey
                      )
                        return;
                      event.preventDefault();
                      selection.onClick();
                    }}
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
                className="relative z-[1] flex size-11 shrink-0 cursor-grab touch-none items-center justify-center rounded-sm text-glyph outline-none focus-visible:outline-2 focus-visible:outline-solid focus-visible:outline-act-ink"
              >
                <ReorderGlyph className="size-5" />
              </button>
            ) : (
              <>
                {comparePicked && (
                  // F-284 (Lists-desktop compare): the board ticks each pick
                  // in a filled box before the chevron.
                  <span
                    aria-hidden="true"
                    data-slot="compare-check"
                    className="flex size-5 shrink-0 items-center justify-center rounded-sm bg-primary text-primary-foreground"
                  >
                    <Check className="size-3.5 stroke-[2.5]" />
                  </span>
                )}
                <ChevronRight
                  aria-hidden
                  strokeWidth={ICON_STROKE}
                  className="mr-2 size-5 shrink-0 text-glyph"
                />
              </>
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
 * right after it ("11 · #1–11"; under a filter, "4 of 11").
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
      className="sticky top-(--band-top) z-10 flex min-h-11 items-center gap-2.5 bg-background py-1"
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
      // The board names a band's region by the band alone; its count and
      // ranks are the head's visible words.
      aria-label={label}
      className="flex flex-col gap-2"
    >
      <BandHead
        band={band}
        label={label}
        // F-285: under a filter, matching of all in the band ("4 of 11").
        count={filtering ? `${shown} of ${count}` : `${count}${range}`}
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

/**
 * Where a band head sticks (V3-14): right under what is pinned above it, with
 * no gap for rows to show through. The scroller's sticky edge is inside its
 * 16 px of padding, so each is 16 less than what is above: a phone's compact
 * bar (45, overlapped by one), from `md` the row of bands (56), from `lg` the
 * header, outside the scroller. Edit order's toolbar (61) is above it on a
 * desktop (V3-20).
 */
const bandTop = (onDesk: boolean, editing: boolean): string => {
  if (!onDesk) return "[--band-top:28px]";
  return editing
    ? "[--band-top:100px] lg:[--band-top:44px]"
    : "[--band-top:40px] lg:[--band-top:-16px]";
};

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
      <div className="sticky top-(--band-top) z-10 flex min-h-11 items-center gap-2.5 bg-background py-1">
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
  viewerIsOwner,
}: {
  item: TierListItemDisplay;
  rank: number;
  viewerIsOwner: boolean;
}) {
  // The lifted row is the same row: the owner's #1 keeps its crown.
  const crown = viewerIsOwner && rank === 1 && isRanked(item.band);
  return (
    <div className="flex min-h-[64px] scale-[1.03] cursor-grabbing items-center gap-3 rounded-md bg-card pl-3 shadow-pop">
      <RankTile
        rank={rank}
        band={item.band}
        crown={crown}
        photoUrl={item.photoUrl}
      />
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

/** The item kinds' paths, as `entryHref` writes them (`/wines/<id>`). */
const ITEM_PATHS = {
  wines: "WINE",
  beers: "BEER",
  spirits: "SPIRIT",
  coffees: "COFFEE",
  sakes: "SAKE",
  teas: "TEA",
} as const;

type ItemTypeName = (typeof ITEM_PATHS)[keyof typeof ITEM_PATHS];

/** What a row's page is: a place, or an item of a kind. */
export type QuickLookEntry =
  | { kind: "place"; id: string }
  | { kind: "item"; type: ItemTypeName; id: string };

/** A row's entry, read back from its page's path; null for anything else. */
export function entryOfHref(href: string): QuickLookEntry | null {
  const match = /^\/([a-z]+)\/([^/?#]+)$/.exec(hrefPath(href));
  if (match === null) return null;
  const [, path = "", id = ""] = match;
  if (path === "places") return { kind: "place", id };
  const type = (ITEM_PATHS as Readonly<Record<string, ItemTypeName>>)[path];
  return type === undefined ? null : { kind: "item", type, id };
}

export const QuickLookItemFavoriteQuery = graphql(
  `
    query QuickLookItemFavorite($id: ID!, $type: ItemType!) {
      item(id: $id, type: $type) {
        __typename
        ... on QueryItemSuccess {
          data {
            __typename
            id
            isFavorite
          }
        }
        ...ActorErrorFields
      }
    }
  `,
  [ActorErrorFieldsFragment],
);

export const QuickLookPlaceFavoriteQuery = graphql(
  `
    query QuickLookPlaceFavorite($id: ID!) {
      place(id: $id) {
        __typename
        ... on Place {
          id
          myInteraction {
            id
            isFavorite
          }
        }
        ...ActorErrorFields
      }
    }
  `,
  [ActorErrorFieldsFragment],
);

/**
 * The viewer's own heart on a row's entry (H5-50): read when the quick look
 * shows it, written with the entry's own mutation. It is the viewer's
 * favourite, whoever's list this is; `known` stays false until the read
 * lands, so the heart never writes from a guess.
 */
export function useEntryFavorite(entry: QuickLookEntry | null) {
  const itemEntry = entry?.kind === "item" ? entry : null;
  const placeEntry = entry?.kind === "place" ? entry : null;
  const [itemRead] = useQuery({
    query: QuickLookItemFavoriteQuery,
    variables: { id: itemEntry?.id ?? "", type: itemEntry?.type ?? "WINE" },
    pause: itemEntry === null,
  });
  const [placeRead] = useQuery({
    query: QuickLookPlaceFavoriteQuery,
    variables: { id: placeEntry?.id ?? "" },
    pause: placeEntry === null,
  });
  const [, setItemFavorite] = useMutation(SetFavoriteMutation);
  const [, recordPlace] = useMutation(RecordPlaceInteractionMutation);
  const key = entry === null ? null : `${entry.kind}:${entry.id}`;
  const [written, setWritten] = useState<{ key: string; on: boolean } | null>(
    null,
  );
  let read: boolean | null = null;
  if (itemEntry !== null) {
    const result = itemRead.data?.item;
    if (result?.__typename === "QueryItemSuccess") {
      read = result.data.id === itemEntry.id ? result.data.isFavorite : null;
    }
  } else if (placeEntry !== null) {
    const result = placeRead.data?.place;
    if (result?.__typename === "Place" && result.id === placeEntry.id) {
      read = result.myInteraction?.isFavorite ?? false;
    }
  }
  const mine = written !== null && written.key === key ? written.on : null;
  const on = mine ?? read ?? false;
  const known = entry !== null && (mine !== null || read !== null);
  const toggle = async (next: boolean) => {
    if (entry === null || key === null) return;
    setWritten({ key, on: next });
    const failed =
      entry.kind === "item"
        ? await setItemFavorite({
            itemId: entry.id,
            type: entry.type,
            favorited: next,
          }).then(
            (response) =>
              response.error !== undefined ||
              !unwrapResult(
                response.data?.setFavorite ?? undefined,
                "SetFavoritePayload",
              ).ok,
          )
        : await recordPlace({
            input: { placeId: entry.id, isFavorite: next },
          }).then(
            (response) =>
              response.error !== undefined ||
              !unwrapResult(
                response.data?.recordPlaceInteraction ?? undefined,
                "PlaceInteraction",
              ).ok,
          );
    if (failed) {
      setWritten({ key, on: !next });
      feedback("refuse");
      notify("Couldn't save that just now.", { tone: "error" });
      return;
    }
    // Favorites, visited before the tap, follows it (R-14).
    refreshPages();
  };
  return { on, known, toggle };
}

/** The board's ≡ (Tier-list edit-order): three bars, not a grip. */
function ReorderGlyph({ className }: { className?: string }) {
  return (
    <svg
      aria-hidden
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={ICON_STROKE}
      strokeLinecap="round"
      className={className}
    >
      <path d="M5 8h14M5 12h14M5 16h14" />
    </svg>
  );
}

/**
 * A held row's quick look (Tier-list quick-look, FI3-23): a floating card
 * over a deep scrim, the counter pill and Close above it; the photo, or the
 * kind's glyph with "Add a photo"; the name light, its meta and the heart;
 * the band chip (the owner's way to change the band, H5-50); the crowd's
 * rating; Directions; then Previous, Open page and Next, named by the
 * list's kind (W3-8).
 */
function QuickLook({
  rows,
  id,
  orderLabel,
  glyph,
  noun,
  isOwner,
  origin,
  onChange,
  onChangeBand,
}: {
  rows: readonly RankedRow[];
  id: string | null;
  orderLabel: string;
  glyph: AppIcon;
  /** The list's kind, one ("place", "wine"). */
  noun: string;
  /** Only the list's owner changes a band. */
  isOwner: boolean;
  origin: UserLocation | null;
  onChange: (id: string | null) => void;
  onChangeBand: (id: string) => void;
}) {
  const at = id === null ? -1 : rows.findIndex((row) => row.item.id === id);
  const [units] = useUnits();
  const row = at < 0 ? null : (rows[at] ?? null);
  const open = row !== null;
  const Glyph = glyph;
  // R-93: a picture that doesn't load is no picture.
  const [failedUrl, setFailedUrl] = useState<string | null>(null);
  const photoUrl = row?.item.photoUrl ?? null;
  const go = (delta: number) => {
    const next = rows[at + delta];
    if (next === undefined) return;
    feedback("tick");
    onChange(next.item.id);
  };
  const returnFocus = useReturnFocus(open);
  useOverlayLayer(open, () => onChange(null));
  const entry = row === null ? null : entryOfHref(row.item.href);
  const favorite = useEntryFavorite(entry);
  const point = row?.item.location ?? null;
  const meters = row === null ? null : distanceFrom(row.item, origin);
  const bandWord =
    row === null ? "" : (BAND_LABELS[row.item.band] ?? "Unrated");
  const crowd = row?.item.publicRating ?? null;
  const crowdCount = row?.item.publicRatingCount ?? null;
  const close = (
    <svg
      aria-hidden
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={ICON_STROKE}
      strokeLinecap="round"
      className="size-6"
    >
      <path d="M6 6l12 12M18 6L6 18" />
    </svg>
  );
  return (
    <DialogPrimitive.Root
      open={open}
      onOpenChange={(next) => {
        if (!next) onChange(null);
      }}
    >
      <DialogPrimitive.Portal>
        <DialogPrimitive.Overlay
          data-slot="quick-look-scrim"
          className="fixed inset-0 z-50 bg-scrim-pk data-[state=closed]:animate-out data-[state=open]:animate-in data-[state=closed]:fade-out-0 data-[state=open]:fade-in-0"
        />
        {row !== null && (
          <DialogPrimitive.Content
            data-slot="quick-look"
            aria-describedby={undefined}
            onCloseAutoFocus={returnFocus}
            onKeyDown={(event) => {
              if (event.key === "ArrowRight") go(1);
              else if (event.key === "ArrowLeft") go(-1);
            }}
            className="fixed inset-x-0 bottom-0 z-50 mx-auto flex max-h-dvh w-full max-w-md flex-col overflow-y-auto px-4 pt-[calc(env(safe-area-inset-top)+8px)] pb-[calc(env(safe-area-inset-bottom)+16px)] outline-none"
          >
            <div className="flex h-13 shrink-0 items-center justify-between pl-0.5 text-on-glass">
              <span
                data-slot="quick-look-counter"
                className="t-cap tabular flex h-8 items-center truncate rounded-disc bg-glass px-3 backdrop-blur-md"
              >
                {at + 1} of {rows.length} · {orderLabel}
              </span>
              <DialogPrimitive.Close asChild>
                <GlassDisc aria-label="Close the quick look">{close}</GlassDisc>
              </DialogPrimitive.Close>
            </div>
            <div
              data-slot="quick-look-photo"
              className="relative flex h-[min(335px,40dvh)] shrink-0 items-center justify-center overflow-hidden rounded-t-lg bg-raised"
            >
              {photoUrl && photoUrl !== failedUrl ? (
                <Image
                  key={photoUrl}
                  src={photoUrl}
                  onError={() => setFailedUrl(photoUrl)}
                  alt=""
                  fill
                  sizes="(min-width: 600px) 448px, 100vw"
                  className="object-cover"
                />
              ) : (
                <span className="flex flex-col items-center gap-3">
                  <Glyph
                    aria-hidden
                    strokeWidth={1.25}
                    className="size-12 text-glyph"
                  />
                  <Button variant="outline" asChild>
                    <Link
                      href={`${row.item.href}${row.item.href.includes("?") ? "&" : "?"}photo=1`}
                      underline="none"
                    >
                      <Camera aria-hidden strokeWidth={ICON_STROKE} />
                      Add a photo
                    </Link>
                  </Button>
                </span>
              )}
            </div>
            <div className="flex flex-col gap-3 rounded-b-lg border border-edge border-t-0 bg-card px-3.5 pt-3 pb-3.5">
              <div className="flex items-start gap-2">
                <div className="flex min-w-0 flex-1 flex-col gap-1">
                  <DialogPrimitive.Title className="t-title m-0 line-clamp-2 break-words font-light text-ink">
                    {row.item.name}
                  </DialogPrimitive.Title>
                  {row.item.subtitle !== "" && (
                    <p className="t-cap tabular m-0 truncate text-ink-2">
                      {[row.item.subtitle, row.item.facets?.state ?? null]
                        .filter((part): part is string => part !== null)
                        .join(", ")}
                    </p>
                  )}
                </div>
                <Heart
                  size="page"
                  on={favorite.on}
                  disabled={!favorite.known}
                  onToggle={(next) => void favorite.toggle(next)}
                />
              </div>
              <div className="flex min-h-11 items-center gap-3">
                {isOwner ? (
                  <button
                    type="button"
                    data-slot="quick-look-band"
                    aria-label={`#${row.rank} in ${bandWord}. Change band`}
                    onClick={() => {
                      feedback("tick");
                      onChangeBand(row.item.id);
                    }}
                    className="-ml-1 flex min-h-11 items-center gap-2 rounded-md border border-edge py-1 pr-2 pl-1 text-ink outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  >
                    <RankTile
                      rank={row.rank}
                      band={row.item.band}
                      crown={false}
                    />
                    <span className="t-head truncate">{bandWord}</span>
                    <ChevronDown
                      aria-hidden
                      strokeWidth={ICON_STROKE}
                      className="size-5 text-glyph"
                    />
                  </button>
                ) : (
                  <span
                    data-slot="quick-look-band"
                    className="flex min-h-11 items-center gap-2 text-ink"
                  >
                    <RankTile
                      rank={row.rank}
                      band={row.item.band}
                      crown={false}
                    />
                    <span className="sr-only">#{row.rank} in </span>
                    <span className="t-head truncate">{bandWord}</span>
                  </span>
                )}
                {crowd !== null && (
                  <span className="flex items-center gap-1.5 text-ink-2">
                    <People
                      aria-hidden
                      strokeWidth={ICON_STROKE}
                      className="size-4"
                    />
                    <span className="t-head tabular text-ink">
                      {formatScore(crowd)}
                    </span>
                    {crowdCount !== null && (
                      <span className="t-cap tabular truncate">
                        ({crowdCount})
                      </span>
                    )}
                  </span>
                )}
              </div>
              {(point !== null || meters !== null) && (
                <div className="flex items-center gap-3">
                  {meters !== null && (
                    <span className="t-body tabular min-w-0 flex-1 truncate text-ink-2">
                      {distanceWords(meters, units)} away
                    </span>
                  )}
                  {point !== null && (
                    <Button variant="outline" asChild className="flex-none">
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
              )}
              <div className="flex items-center gap-2">
                <IconButton
                  variant="outline"
                  className="rounded-md"
                  aria-label={`Previous ${noun}`}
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
                  className="rounded-md"
                  aria-label={`Next ${noun}`}
                  disabled={at >= rows.length - 1}
                  onClick={() => go(1)}
                >
                  <ChevronRight />
                </IconButton>
              </div>
            </div>
          </DialogPrimitive.Content>
        )}
      </DialogPrimitive.Portal>
    </DialogPrimitive.Root>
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
  originName,
  order = "rank",
  onClearSearch,
  onClearFilters,
  onEdited,
  onUndo,
  onAdd,
  arrangeTools,
  onDone,
  desktop,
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
  const pickedIdRef = useRef(pickedId);
  pickedIdRef.current = pickedId;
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
      call: { band: number; orderedIds: string[]; movedId: string },
      rollback: BandMap,
      toast: string | null,
      /** The moved row's name, for the Undo's accessible name (FR-8). */
      rowName = "",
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
      const seq = result.editSeq ?? null;
      onEditedRef.current?.(seq);
      if (toast === null) {
        // The move is now the top of the history: an earlier edit's toast
        // would take back this move instead of what it names.
        dismissNotification(TIER_LIST_EDIT_TOAST);
      } else {
        notify(toast, {
          id: TIER_LIST_EDIT_TOAST,
          // H-29: the move's own seq, so Undo takes back this move or is
          // refused, never an edit another device made since. No seq, no Undo.
          ...(onUndoRef.current === undefined || seq === null
            ? {}
            : {
                undo: () => onUndoRef.current?.(seq),
                ...undoToastOptions("moving", rowName),
              }),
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
      const beforeMap = preDragMap ?? map;
      const onIndex = isIndexBand(over.id);
      // LISTS-5: dropped on its own band in the index, it stays where it was.
      if (destBand === null || (onIndex && destBand === sourceBand)) {
        setBandMap(cloneBandMap(beforeMap));
        return;
      }

      const moving = String(active.id);
      const finalMap = dropOn(map, moving, String(over.id), destBand);
      if (finalMap !== map) setBandMap(finalMap);

      const call = reorderCallFor(beforeMap, finalMap, sourceBand, destBand);
      if (call === null) return;
      feedback("tick");
      // From the index the row lands out of sight, so a toast says where.
      const rank = onIndex ? rankOf(finalMap, moving) : null;
      void persist(
        { ...call, movedId: moving },
        cloneBandMap(beforeMap),
        rank === null ? null : `Moved to #${rank} · ${BAND_LABELS[destBand]}`,
        itemMap.get(moving)?.name ?? "",
      );
    },
    [canEdit, findBandForItem, itemMap, persist],
  );

  const handleDragCancel = useCallback(() => {
    setActiveId(null);
    dragSourceBandRef.current = null;
    setBandMap(
      cloneBandMap(dragInitialBandMapRef.current ?? initialBandMapRef.current),
    );
    dragInitialBandMapRef.current = null;
  }, []);

  /** RESILIENCE-22: a drag in words, its row by name and where it stands. */
  const announcements = useMemo((): Announcements => {
    const nameOf = (id: UniqueIdentifier) =>
      itemMap.get(String(id))?.name ?? "The row";
    const place = (
      id: UniqueIdentifier,
      over: { id: UniqueIdentifier } | null,
    ): string | null => {
      const map = bandMapRef.current;
      const band =
        over === null
          ? findBandForItem(id)
          : (parseBandFromContainerId(over.id) ?? findBandForItem(over.id));
      if (band === null) return null;
      const landed =
        over === null ? map : dropOn(map, String(id), String(over.id), band);
      const at = (landed[band] ?? []).indexOf(String(id));
      return at < 0
        ? null
        : `#${rankOf(landed, String(id))} in ${BAND_LABELS[band]}`;
    };
    return {
      onDragStart: ({ active }) =>
        `Picked up ${nameOf(active.id)}, ${place(active.id, null) ?? ""}.`,
      onDragOver: ({ active, over }) => {
        const at = over === null ? null : place(active.id, over);
        return at === null ? undefined : `${nameOf(active.id)}, ${at}.`;
      },
      onDragEnd: ({ active, over }) => {
        const at = over === null ? null : place(active.id, over);
        return at === null
          ? `${nameOf(active.id)} stays where it was.`
          : `${nameOf(active.id)} moved to ${at}.`;
      },
      onDragCancel: ({ active }) =>
        `Move cancelled. ${nameOf(active.id)} stays where it was.`,
    };
  }, [findBandForItem, itemMap]);

  /**
   * One dock move (SPEC 16, 17): optimistic, rolled back on a refusal, its
   * rank computed once by `moveEntry` and said in the toast.
   */
  const applyMove = useCallback(
    async (id: string, move: EntryMove | EdgeMove) => {
      // The owner's only. Up and down live in Edit order; a band move also
      // comes from the quick look's band chip (H5-50).
      if (!isOwner || movingRef.current) return;
      const before = bandMapRef.current;
      const next =
        move.kind === "top" || move.kind === "end"
          ? moveToEdge(before, id, move.kind)
          : moveEntry(before, id, move);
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
        // H5-131: the history's Undo names the row that moved.
        { ...next.call, movedId: id },
        cloneBandMap(before),
        // LST-44 / WALK-19: the board's words, the rank first.
        crowned
          ? `New #1 · ${name}`
          : `Moved to #${next.rank} · ${BAND_LABELS[next.band]}`,
        name,
      );
      movingRef.current = false;
    },
    [isOwner, itemMap, persist],
  );

  /**
   * Remove without asking (KIT § 4: reversible, so a toast with Undo).
   * Optimistic, rolled back on a refusal.
   */
  const handleRemove = useCallback(
    async (itemId: string) => {
      // The owner's only: Edit order's band sheet, or the quick look's.
      if (!isOwner) return;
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
        onEditedRef.current?.(result.editSeq ?? null);
        // H5C-be-read-1: the removal's own seq, so Undo takes back exactly
        // this removal.
        const seq = result.editSeq ?? undefined;
        notify(`Removed ${name}`, {
          id: TIER_LIST_EDIT_TOAST,
          ...(onUndoRef.current === undefined
            ? {}
            : {
                undo: () => onUndoRef.current?.(seq),
                ...undoToastOptions("removing", name),
              }),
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
    [isOwner, itemMap, tierListId, router, removeItemFromTierListAction],
  );

  const handlePick = useCallback((id: string) => {
    setPickedId((current) => (current === id ? null : id));
  }, []);

  // F-214 (V3-5): wherever a move, its Undo or a pick leaves the picked
  // row, it stays in sight: under the band head, over the dock.
  useLayoutEffect(() => {
    if (pickedId === null || bandMap === null) return;
    keepRowInView(pickedId);
  }, [pickedId, bandMap]);

  // ---------------------------------------------------------------------------
  // What is drawn
  // ---------------------------------------------------------------------------

  const [quickLookId, setQuickLookId] = useState<string | null>(null);
  const deskRef = useRef(desktop);
  deskRef.current = desktop;
  const onDesk = desktop !== undefined;
  /** The quick look's band chip opened the band sheet for this row. */
  const [lookBandId, setLookBandId] = useState<string | null>(null);
  const openBandSheetFor = useCallback(
    (id: string) => {
      if (isOwner) setLookBandId(id);
    },
    [isOwner],
  );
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
  const [units] = useUnits();
  const byCrowd = order === "crowd" && !canEdit;
  const metaOf = useCallback(
    (item: TierListItemDisplay) => {
      const meta = rowMeta(
        item,
        isOwner,
        showDistance ? distanceFrom(item, origin) : null,
        units,
      );
      if (!byCrowd) return meta;
      // LISTS-15: the score the rows are in order of, first, so a long
      // where line never cuts it.
      const everyone =
        item.publicRating === null
          ? "No ratings yet"
          : `Everyone ${formatScore(item.publicRating)}`;
      return meta === "" ? everyone : `${everyone} · ${meta}`;
    },
    [byCrowd, isOwner, origin, showDistance, units],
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
      case "rank":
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

  // Lists-desktop: the page's selection walks the rows as drawn.
  useEffect(() => {
    deskRef.current?.onRows(rankedRows);
  }, [rankedRows]);

  /**
   * DSB-68, Edit order's keys (desktop): Alt ↑/↓ move, Alt ⇧ ↑/↓ to the top
   * or end of the band, 5…1 to that band, Delete removes, Esc is Done. They
   * act on the picked row, else the row holding focus; never from a field
   * or under a dialog, and never for anyone but the owner.
   */
  useEffect(() => {
    if (!onDesk || !canEdit) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.defaultPrevented || event.metaKey || event.ctrlKey) return;
      if (isTyping(event.target)) return;
      const target = event.target instanceof Element ? event.target : null;
      if (target?.closest("[role='dialog']")) return;
      if (event.key === "Escape") {
        if (document.querySelector("[role='dialog']") !== null) return;
        event.preventDefault();
        onDone?.();
        return;
      }
      const focusedId =
        target?.closest<HTMLElement>("[data-slot='tier-list-entry']")?.id ??
        null;
      // F-99: J / K pick the next or previous row as drawn (the page's own
      // J/K selection is off in Edit order), so Alt ↑/↓ have a row to move.
      const step =
        event.altKey || event.shiftKey
          ? 0
          : event.key === "j"
            ? 1
            : event.key === "k"
              ? -1
              : 0;
      if (step !== 0) {
        if (rankedRows.length === 0) return;
        const from = pickedIdRef.current ?? focusedId;
        const at = rankedRows.findIndex((row) => row.item.id === from);
        const index =
          at === -1
            ? step > 0
              ? 0
              : rankedRows.length - 1
            : Math.min(rankedRows.length - 1, Math.max(0, at + step));
        const next = rankedRows[index]?.item.id;
        if (next === undefined) return;
        event.preventDefault();
        setPickedId(next);
        document
          .getElementById(next)
          ?.querySelector<HTMLElement>("button[aria-pressed]")
          ?.focus({ preventScroll: true });
        return;
      }
      const id = pickedIdRef.current ?? focusedId;
      if (id === null || !itemMap.has(id)) return;
      let move: EntryMove | EdgeMove | null = null;
      if (event.altKey && event.key === "ArrowUp")
        move = event.shiftKey ? { kind: "top" } : { kind: "up" };
      else if (event.altKey && event.key === "ArrowDown")
        move = event.shiftKey ? { kind: "end" } : { kind: "down" };
      else if (!event.altKey && /^[1-5]$/.test(event.key))
        move = { kind: "band", band: Number(event.key) };
      else if (
        !event.altKey &&
        (event.key === "Delete" || event.key === "Backspace")
      ) {
        event.preventDefault();
        void handleRemove(id);
        return;
      }
      if (move === null) return;
      event.preventDefault();
      setPickedId(id);
      void applyMove(id, move);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [applyMove, canEdit, handleRemove, itemMap, onDesk, onDone, rankedRows]);

  const layout = !reduceMotion && activeId === null;
  const activeItem = activeId ? itemMap.get(String(activeId)) : null;
  const picked = pickedId === null ? null : (itemMap.get(pickedId) ?? null);
  const pickedRank = pickedId === null ? null : rankOf(bandMap, pickedId);
  const pickedBand =
    pickedId === null
      ? null
      : (BANDS.find((band) => bandMap[band]?.includes(pickedId)) ?? null);

  // The band sheet serves the pick in Edit order, or the quick look's band
  // chip (H5-50: one band move, no Edit order needed; the owner's only).
  const sheetId = lookBandId ?? pickedId;
  const sheetRow = sheetId === null ? null : (itemMap.get(sheetId) ?? null);
  const sheetRank = sheetId === null ? null : rankOf(bandMap, sheetId);
  const sheetBand =
    sheetId === null
      ? null
      : (BANDS.find((band) => bandMap[band]?.includes(sheetId)) ?? null);
  const sheetOpen = lookBandId !== null || bandSheetOpen;
  const setSheetOpen = (open: boolean) => {
    if (open) {
      setBandSheetOpen(true);
      return;
    }
    setLookBandId(null);
    setBandSheetOpen(false);
  };
  const sheetCounts = Object.fromEntries(
    RANKED.map((band) => [band, bandMap[band]?.length ?? 0]),
  );
  const bandSheets =
    sheetRow !== null && sheetRank !== null && sheetBand !== null ? (
      isRanked(sheetBand) ? (
        <BandSheet
          open={sheetOpen}
          onOpenChange={setSheetOpen}
          subject={sheetRow.name}
          rank={sheetRank}
          band={sheetBand}
          listType={listType}
          listName={listName}
          counts={sheetCounts}
          onChoose={(band) => {
            setSheetOpen(false);
            void applyMove(sheetRow.id, { kind: "band", band });
          }}
          onRemove={() => {
            setSheetOpen(false);
            if (quickLookId === sheetRow.id) setQuickLookId(null);
            void handleRemove(sheetRow.id);
          }}
        />
      ) : (
        <UnratedBandSheet
          open={sheetOpen}
          onOpenChange={setSheetOpen}
          subject={sheetRow.name}
          rank={sheetRank}
          listName={listName}
          counts={sheetCounts}
          onChoose={(band) => {
            setSheetOpen(false);
            void applyMove(sheetRow.id, { kind: "band", band });
          }}
          onRemove={() => {
            setSheetOpen(false);
            if (quickLookId === sheetRow.id) setQuickLookId(null);
            void handleRemove(sheetRow.id);
          }}
        />
      )
    ) : null;

  const quickLook = (
    <QuickLook
      rows={rankedRows}
      id={quickLookId}
      orderLabel={ORDER_LABELS[order]}
      glyph={glyph}
      noun={noun(1)}
      isOwner={isOwner}
      origin={origin}
      onChange={setQuickLookId}
      onChangeBand={openBandSheetFor}
    />
  );
  const footer = (
    <p className="t-cap tabular m-0 py-2 text-center text-ink-3">
      {filtering
        ? `${drawnTotal} of ${items.length} ${noun(items.length)}`
        : `${items.length} ${noun(items.length)}`}
      {showDistance ? ` · distances from ${originName ?? "you"}` : ""}
    </p>
  );

  const noMatch =
    filtering && drawnTotal === 0 ? (
      <NoMatch
        query={query}
        filtered={filtered}
        noun={noun}
        onClearSearch={onClearSearch}
        onClearFilters={onClearFilters}
      />
    ) : null;
  // F-266 (FR-22): on the desk the head, and in rank order the band index, stay beside the
  // empty state (below); on a phone the empty state is the whole board.
  if (noMatch !== null && !onDesk) return noMatch;

  // ---------------------------------------------------------------------------
  // Nearest, by city, the crowd's rating: rows out of band order, ranks kept
  // ---------------------------------------------------------------------------

  if (order !== "rank" && !canEdit && noMatch === null) {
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
      <DeskContext.Provider value={desktop ?? null}>
        <RowGlyphContext.Provider value={glyph}>
          <div
            data-slot="tier-board"
            className={cn("flex flex-col gap-4", bandTop(onDesk, false))}
          >
            {/* The desktop's toolbar stays over a Nearest or By city order,
              so its sort, Filter and Near me can take it back to rank. */}
            {onDesk && desktop?.head}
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
            {bandSheets}
            {quickLook}
          </div>
        </RowGlyphContext.Provider>
      </DeskContext.Provider>
    );
  }

  // DSB-54: the band the first row on screen sits in; while dragging, the
  // band the lifted row would land in (edit-dragging).
  const currentBand =
    sections.find(
      (section) =>
        section.shown > 0 &&
        topIndex >= section.indexOffset &&
        topIndex < section.indexOffset + section.shown,
    )?.band ?? null;
  const targetBand =
    activeId === null ? null : findBandForItem(String(activeId));
  const bandIndex = onDesk ? (
    <BandIndex
      // F-266 (FR-22): a filter keeps every band, each with "n of m".
      sections={sections.filter(
        (section) => isRanked(section.band) || section.ids.length > 0,
      )}
      filtering={filtering}
      currentBand={targetBand ?? currentBand}
      targeted={targetBand !== null}
      editing={canEdit}
      moving={canEdit && picked !== null ? picked.name : null}
      noun={noun}
      onBand={(band) => {
        // In Edit order a click drops the picked row there (Doors); the
        // index says so while a row is picked (F-97), never a bare "Jump to".
        if (canEdit && pickedId !== null && isRanked(band)) {
          void applyMove(pickedId, { kind: "band", band });
          return;
        }
        document
          .querySelector<HTMLElement>(
            `[data-slot="band-bar"][data-band="${band}"]`,
          )
          ?.scrollIntoView({ block: "start" });
        const first = rankedRows.find((row) => row.item.band === band);
        if (!canEdit && first !== undefined) desktop?.onJump?.(first.item.id);
      }}
      Target={parts.IndexBand}
    />
  ) : null;

  if (noMatch !== null) {
    return (
      <div
        data-slot="tier-board"
        className="flex gap-6 max-lg:flex-col max-lg:gap-2"
      >
        {order === "rank" ? bandIndex : null}
        <section
          className={cn(
            "flex min-w-0 flex-1 flex-col gap-4",
            desktop?.wide !== true && "lg:max-w-180",
          )}
        >
          {desktop?.head}
          {desktop?.noMatch ?? noMatch}
        </section>
      </div>
    );
  }

  return (
    <DeskContext.Provider value={desktop ?? null}>
      <BoardPartsContext.Provider value={parts}>
        <RowGlyphContext.Provider value={glyph}>
          <parts.Board
            id={dndId}
            overlay={
              activeItem ? (
                <DragOverlayRow
                  item={activeItem}
                  rank={rankOf(bandMap, activeItem.id) ?? 0}
                  viewerIsOwner={isOwner}
                />
              ) : null
            }
            onDragStart={handleDragStart}
            onDragOver={handleDragOver}
            onDragEnd={handleDragEnd}
            onDragCancel={handleDragCancel}
            announcements={announcements}
          >
            {/* F-214: no rows as the browser's scroll anchor, so a reordered
            row never drags the view with it; keepRowInView scrolls. */}
            <div
              ref={boardRef}
              data-slot="tier-board"
              className={cn(
                "flex gap-1 [overflow-anchor:none]",
                bandTop(onDesk, canEdit),
                onDesk && "gap-6 max-lg:flex-col max-lg:gap-2",
              )}
            >
              {/* Lists-desktop: the band index comes before "Ranked" in
              reading order, as the board's outline has it. */}
              {bandIndex}
              <section
                aria-label={onDesk ? "Ranked" : undefined}
                className={cn(
                  "flex min-w-0 flex-1 flex-col gap-4",
                  onDesk && desktop?.wide !== true && "lg:max-w-180",
                )}
              >
                {onDesk && desktop?.head}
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
                      metaOf={metaOf}
                      canEdit={canEdit}
                      viewerIsOwner={isOwner}
                      pickedId={pickedId}
                      {...(selectedItemId === undefined
                        ? {}
                        : { selectedItemId })}
                      layout={layout}
                      visible={visible}
                      onPick={handlePick}
                      onQuickLook={setQuickLookId}
                    />
                  ),
                )}
                {footer}
              </section>
              {/* DECISIONS 38: the scrubber on the left, never moving; under a
              filter there is too little to scrub. In reading order it follows
              the bands, as on the board; `-order-1` draws it first. */}
              {!filtering && !onDesk && (
                // F-89c (N-30): a 48 px lane down the board's whole height, and
                // in it the short rail, held low (its bottom 166 px up).
                <div
                  data-slot="scrubber-lane"
                  className="-order-1 w-12 shrink-0 self-stretch"
                >
                  <div className="sticky" style={{ top: SHORT_RAIL_TOP }}>
                    <Scrubber
                      short
                      bands={scrubberBands}
                      aria-label="Move through the list"
                      value={Math.min(topIndex, Math.max(0, drawnTotal - 1))}
                      onValueChange={jumpTo}
                    />
                  </div>
                </div>
              )}
            </div>

            {canEdit && !onDesk && (
              // LST-39 / LST-40: an opaque bar. Nothing picked: the caption, Add
              // and Done. A row picked: where it stands, and the ways to move it.
              // F-91: the dock's treatment, flush and full width with a
              // hairline top (Tier-list edit-order `.ebar`), not a floating bar.
              <ActionBar
                role="region"
                aria-label="Rearranging"
                data-slot="edit-bar"
                className="sticky -bottom-4 -mx-4 -mb-4 mt-3 w-auto max-w-none flex-col items-stretch gap-2 rounded-none border-edge border-t bg-card! px-4 pt-2 pb-2.5"
              >
                <div className="flex min-h-11 items-center gap-1">
                  <p
                    className="t-cap tabular m-0 min-w-0 flex-1 truncate px-1 text-ink-2"
                    aria-live="polite"
                  >
                    {picked !== null &&
                    pickedRank !== null &&
                    pickedBand !== null
                      ? `#${pickedRank} · ${picked.name} · ${BAND_LABELS[pickedBand]}`
                      : `Drag ≡ or tap a ${noun(1)} to move it`}
                  </p>
                  {arrangeTools}
                </div>
                {/* H-28: no button narrower than its words. Where they don't all
                fit (320 px, large text) the last goes to a line of its own;
                Done grows only there. */}
                <div className="flex flex-wrap items-center gap-2">
                  {picked === null ? (
                    onAdd !== undefined && (
                      <Button
                        variant="outline"
                        className="min-w-fit grow-[999] basis-0"
                        onClick={onAdd}
                      >
                        <Add aria-hidden strokeWidth={ICON_STROKE} />
                        Add a {noun(1)}
                      </Button>
                    )
                  ) : (
                    <>
                      {/* F-91: square, 52 wide, named as the board names them. */}
                      <IconButton
                        variant="outline"
                        data-shape="square"
                        className="h-11 w-13 rounded-md"
                        aria-label="Move up one"
                        onClick={() =>
                          pickedId && void applyMove(pickedId, { kind: "up" })
                        }
                      >
                        <ChevronUp />
                      </IconButton>
                      <IconButton
                        variant="outline"
                        data-shape="square"
                        className="h-11 w-13 rounded-md"
                        aria-label="Move down one"
                        onClick={() =>
                          pickedId && void applyMove(pickedId, { kind: "down" })
                        }
                      >
                        <ChevronDown />
                      </IconButton>
                      <Button
                        variant="outline"
                        className="min-w-fit grow-[999] basis-0 px-3"
                        onClick={() => setBandSheetOpen(true)}
                      >
                        Move to band…
                      </Button>
                    </>
                  )}
                  <Button
                    className={cn(
                      "min-w-fit",
                      picked === null ? "grow-[999] basis-0" : "grow",
                    )}
                    onClick={onDone}
                  >
                    Done
                  </Button>
                </div>
              </ActionBar>
            )}

            {bandSheets}
            {quickLook}
          </parts.Board>
        </RowGlyphContext.Provider>
      </BoardPartsContext.Provider>
    </DeskContext.Provider>
  );
}

/**
 * DSB-54, Lists-desktop `ranked`: the sticky 168 band index beside the rows.
 * A click jumps to the band; in Edit order it drops the picked row there,
 * and each band names its key (5 is Outstanding). The band in view is
 * `aria-current="location"`; while dragging, the band the row would land in.
 */
function BandIndex({
  sections,
  filtering,
  currentBand,
  targeted,
  editing,
  moving = null,
  noun,
  onBand,
  Target,
}: {
  sections: readonly {
    band: number;
    ids: readonly string[];
    rankOffset: number;
    shown: number;
  }[];
  filtering: boolean;
  currentBand: number | null;
  /** `currentBand` is a drag's target, not the band in view. */
  targeted: boolean;
  editing: boolean;
  /**
   * F-97: the picked row's name in Edit order. A click then moves it, so the
   * index says so ("Move <name> to", each band "Move <name> to <band>").
   */
  moving?: string | null;
  noun: (count: number) => string;
  onBand: (band: number) => void;
  /** What a dragged row can drop on (`BoardParts.IndexBand`). */
  Target: BoardParts["IndexBand"];
}) {
  return (
    <nav
      aria-label="Jump to a band"
      data-slot="band-index"
      // DESK-7: under `lg` the bands are one row of chips over the list, in
      // the 56 px the sticky band heads leave above them, at the very top of
      // the scroller: its sticky edge is inside its 16 px of padding.
      className="sticky top-4 flex w-42 shrink-0 flex-col gap-1 self-start max-lg:-top-4 max-lg:z-[11] max-lg:w-full max-lg:flex-row max-lg:items-center max-lg:overflow-x-auto max-lg:bg-background max-lg:px-0.5 max-lg:py-1.5"
    >
      <p
        className={cn(
          "t-cap m-0 truncate px-3 pb-1 text-ink-2 max-lg:max-w-40 max-lg:shrink-0 max-lg:px-0 max-lg:pr-1 max-lg:pb-0",
          !editing && "max-lg:hidden",
        )}
      >
        {moving !== null
          ? `Move ${moving} to`
          : editing
            ? "Bands · keys"
            : "Bands"}
      </p>
      {sections.map(({ band, ids, rankOffset, shown }) => {
        const label = BAND_LABELS[band] ?? "Unrated";
        const count = filtering ? shown : ids.length;
        const from = rankOffset + 1;
        const to = rankOffset + ids.length;
        const range =
          filtering || ids.length === 0
            ? ""
            : from === to
              ? ` · #${from}`
              : ` · #${from}–${to}`;
        const current = band === currentBand;
        const key = editing && isRanked(band) ? String(band) : null;
        const verb =
          moving !== null && isRanked(band)
            ? `Move ${moving} to ${label}`
            : `Jump to ${label}`;
        return (
          <Target key={band} band={band}>
            <button
              type="button"
              data-band={band}
              aria-current={current ? "location" : undefined}
              aria-keyshortcuts={key ?? undefined}
              aria-label={`${verb}, ${count} ${noun(count)}${key === null ? "" : `, key ${key}`}`}
              onClick={() => onBand(band)}
              className={cn(
                "flex min-h-13 w-full items-center gap-2.5 rounded-md px-3 text-left outline-none max-lg:min-h-11 max-lg:w-auto max-lg:shrink-0 max-lg:gap-2 max-lg:border max-lg:border-edge-2 hover:bg-raised focus-visible:outline-2 focus-visible:outline-solid focus-visible:outline-act-ink",
                current && "bg-sel hover:bg-sel",
                current && targeted && "ring-2 ring-ink ring-inset",
              )}
            >
              {isRanked(band) ? (
                <BandMarker band={band} />
              ) : (
                <span
                  aria-hidden
                  className="inline-block h-5 w-1.5 shrink-0 rounded-[3px] bg-raised"
                />
              )}
              <span className="flex min-w-0 flex-1 flex-col max-lg:flex-row max-lg:items-baseline max-lg:gap-1.5">
                <span className="t-body truncate font-medium text-ink">
                  {label}
                </span>
                <span className="t-cap tabular text-ink-2">
                  {/* F-266 (FR-22): under a filter, "4 of 11", zeros too. */}
                  {filtering ? `${shown} of ${ids.length}` : count}
                  <span className="max-lg:hidden">{range}</span>
                </span>
              </span>
              {key !== null && (
                <kbd className="t-micro tabular flex size-6 shrink-0 items-center justify-center rounded-sm border border-edge-2 text-ink-2">
                  {key}
                </kbd>
              )}
            </button>
          </Target>
        );
      })}
    </nav>
  );
}

/** Alt ⇧ ↑ / ↓ in Edit order (desktop): to the top or the end of its band. */
type EdgeMove = { kind: "top" } | { kind: "end" };

/**
 * `moveEntry`'s shape for a move to the band's top or end: one call, the
 * band's full membership, the moved row named. Null when it is there already.
 */
export function moveToEdge(
  before: BandMap,
  id: string,
  edge: EdgeMove["kind"],
): ReturnType<typeof moveEntry> {
  const band = BANDS.find((b) => (before[b] ?? []).includes(id));
  if (band === undefined) return null;
  const ids = (before[band] ?? []).filter((other) => other !== id);
  const orderedIds = edge === "top" ? [id, ...ids] : [...ids, id];
  if (orderedIds.every((other, i) => before[band]?.[i] === other)) return null;
  const after: BandMap = {};
  for (const b of BANDS) after[b] = [...(before[b] ?? [])];
  after[band] = orderedIds;
  const rank = rankOf(after, id);
  if (rank === null) return null;
  return { after, call: { band, orderedIds, movedId: id }, band, rank };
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
