"use client";

/**
 * The tier list page (screens/Tier-list, DECISIONS 37–41; J-26, J-27): the
 * name, light and wrapping, with who sees it and how many; the "⋯" sheet
 * (Show on the map, Share, Details — LST-1, LST-38); the Ranked / Insights
 * segments (`?tab=`, with `?item=` scrolling to an entry) beside "By rank",
 * which opens the Arrange sheet (By rank, Nearest, By city, the crowd's
 * rating, and Edit order — LST-26). Search is pulled down from the top
 * (LST-6). Under Ranked: the filter strip, the board, and the dock — Filter,
 * Near me and the one primary, Add (LST-3). The Filter sheet groups by
 * Place type, City, State and Band, or for drinks Style, Country, Maker and
 * Band (J-27). The title folds into the bar on scroll (LST-36).
 *
 * Edit order is the lock (DECISIONS 41): the board is read-only until the
 * owner opens it, and then the board's own bar moves the picked row. Every
 * edit's toast offers Undo, which steps the list's server-side history
 * (`TierList.editHistory`), as ⌘Z does. A new entry lands in the band your
 * own rating puts it in (`bandForScore`).
 */

import { parseAsStringLiteral, useQueryState } from "nuqs";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ActionBar } from "@/components/app/ActionBar";
import { AppBar } from "@/components/app/AppBar";
import { BottomSheet } from "@/components/app/BottomSheet";
import { EmptyState } from "@/components/app/EmptyState";
import { FilterChip } from "@/components/app/FilterChip";
import {
  Add,
  Arrange,
  Check,
  ChevronDown,
  ChevronRight,
  Close,
  Edit,
  Filter,
  ICON_STROKE,
  Lists,
  MapIcon,
  More,
  MyLocation,
  Search,
  ShareOut,
} from "@/components/app/icons";
import { Link } from "@/components/app/Link";
import { notify } from "@/components/app/notify";
import { PermissionRequest } from "@/components/app/overlays/PermissionRequest";
import {
  BandMarker,
  type Band as RankedBand,
} from "@/components/app/parts/Rank";
import { MorphTitle } from "@/components/app/RouteTransition";
import { useGeolocation } from "@/components/map/hooks/useGeolocation";
import { ListShareSheet } from "@/components/share/ListShareSheet";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Tabs, TabsContent } from "@/components/ui/tabs";
import { useBackgroundRefresh } from "@/hooks/useBackgroundRefresh";
import { feedback } from "@/lib/feedback";
import { cn } from "@/lib/utils";
import { type AddEntryCandidate, AddEntryModal } from "./AddEntryModal";
import { useTierListActions } from "./actions";
import {
  distanceFrom,
  FACET_TITLES,
  type FacetKey,
  facetKeysFor,
  facetOptions,
  filterChips,
  filterCount,
  type ListFilter,
  matchesFilter,
  NEAR_RADII,
  type NearRadius,
  NO_FILTER,
  nearLabel,
  onListHrefs,
  toggleFacet,
  withoutChip,
} from "./adapter";
import { addedMessage } from "./add-entry";
import { entryNoun } from "./constants";
import {
  bandForScore,
  historyActionLabel,
  historyStepMessage,
  stepSeq,
  type TierListHistoryView,
} from "./history";
import { TierListInsightsPanel } from "./insights/TierListInsightsPanel";
import { ListDetailsSheet } from "./lists/ListSheets";
import {
  type BoardOrder,
  matchesQuery,
  ORDER_LABELS,
  TIER_LIST_EDIT_TOAST,
  TierListView,
} from "./TierListView";
import type { TierListData, TierListInsightsData } from "./types";

interface TierListViewPageProps {
  data: TierListData;
  insightsData: TierListInsightsData;
}

/** LST-10: who sees the list, in the Lists index's words. */
export const PRIVACY_WORDS: Readonly<Record<string, string>> = {
  PRIVATE: "Only me",
  FRIENDS: "Friends",
  PUBLIC: "Everyone",
};

/**
 * LST-23 / A11Y-3: a 44 segment in a 46 strip with the edge-2 group outline;
 * the selected one is the `sel` fill with an ink outline, never teal.
 */
const TRIGGER =
  "t-head h-11 flex-1 rounded-segment text-ink-3 outline-none focus-visible:outline-2 focus-visible:outline-act-ink aria-pressed:bg-sel aria-pressed:text-ink aria-pressed:inset-ring aria-pressed:inset-ring-ink";

/** A sheet row: 56 tall, its divider inset at the text (A123). */
const SHEET_ROW =
  "flex min-h-14 w-full items-center gap-4 text-left text-ink outline-none focus-visible:outline-2 focus-visible:outline-act-ink";

/** How many chips a Filter group shows before "N more" (A134). */
const GROUP_CHIPS = 6;

/** A pull this far past the top reveals the search (LST-6). */
const PULL_TO_SEARCH_PX = 56;

/** The compact bar's height: an AppBar (44px) and its hairline (F-215). */
const COMPACT_BAR_PX = 45;

/** The orders the Arrange sheet offers for a list of this type. */
const ordersFor = (listType: string): readonly BoardOrder[] =>
  listType === "place" ? ["rank", "near", "city", "crowd"] : ["rank", "crowd"];

/**
 * How long an Undo tapped right after an edit on this page waits for the
 * refreshed history to name that edit (`markEdited` cannot know its seq),
 * and how often it looks. The refresh is a few hundred ms; past this the
 * tap says so instead of stepping blind.
 */
const STEP_SEQ_WAIT_MS = 4000;
const STEP_SEQ_POLL_MS = 100;

const NO_HISTORY: TierListHistoryView = {
  canUndo: false,
  canRedo: false,
  undo: null,
  redo: null,
};

/**
 * Where Undo / Redo stand, from the server, with an edit made on this page
 * reflected before the refresh lands: a fresh edit can always be undone and
 * has always cleared Redo. The server's answer replaces it when it comes.
 */
function useHistory(server: TierListHistoryView | null) {
  const [history, setHistory] = useState<TierListHistoryView>(
    server ?? NO_HISTORY,
  );
  useEffect(() => {
    setHistory(server ?? NO_HISTORY);
  }, [server]);
  const markEdited = useCallback(() => {
    setHistory((current) => ({
      ...current,
      canUndo: true,
      canRedo: false,
      // Which edit it is arrives with the refresh; until then the button
      // says "Undo" without naming it.
      undo: null,
      redo: null,
    }));
  }, []);
  return { history, setHistory, markEdited };
}

/**
 * The newest edit the list's history names: what an Edit order session opens
 * on. Every edit made after it carries a higher `seq`.
 */
const newestSeq = (history: TierListHistoryView): number =>
  Math.max(history.undo?.seq ?? 0, history.redo?.seq ?? 0);

/**
 * FR-8 (W3-2): inside an Edit order session, Undo and Redo reach only the
 * edits made since it opened (`floor`, the newest seq then). A fresh
 * session, a reload included, offers neither: one tap must never take back
 * the list's creation-time bulk add. `floor` null: no session, no limit.
 * An edit made here that the refresh has not named yet (`undo` null with
 * `canUndo`) is this session's, so it stays undoable.
 */
export function sessionHistory(
  history: TierListHistoryView,
  floor: number | null,
): TierListHistoryView {
  if (floor === null) return history;
  const canUndo =
    history.canUndo && (history.undo === null || history.undo.seq > floor);
  const canRedo =
    history.canRedo && history.redo !== null && history.redo.seq > floor;
  return {
    canUndo,
    canRedo,
    undo: canUndo ? history.undo : null,
    redo: canRedo ? history.redo : null,
  };
}

export function TierListViewPage({
  data,
  insightsData,
}: TierListViewPageProps) {
  const TAB_VALUES = ["rankings", "insights"] as const;
  const [tab, setTab] = useQueryState(
    "tab",
    parseAsStringLiteral(TAB_VALUES).withDefault("rankings"),
  );
  const [selectedItemId] = useQueryState("item");
  // H5-92: `?add=1` (the map's Add to this list) opens the add sheet.
  const [addParam, setAddParam] = useQueryState("add");

  const refresh = useBackgroundRefresh();
  const { addItemsToTierListAction, undoAction, redoAction } =
    useTierListActions();
  const [arranging, setArranging] = useState(false);
  const [addOpen, setAddOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState<ListFilter>(NO_FILTER);
  const [order, setOrder] = useState<BoardOrder>("rank");
  const [sortOpen, setSortOpen] = useState(false);
  /**
   * Bumped on every open and used as the picker's `key`, so each open starts
   * from an empty search: a reopened picker showing the last query's rows
   * reads as fresh results.
   */
  const [addSession, setAddSession] = useState(0);
  const onList = useMemo(() => onListHrefs(data.items), [data.items]);
  const [adding, setAdding] = useState(false);
  const [addError, setAddError] = useState<string | null>(null);
  const {
    history: listHistory,
    setHistory,
    markEdited,
  } = useHistory(data.history);
  const steppingRef = useRef(false);

  const canArrange = data.isOwner;
  const isArranging = canArrange && arranging;
  /** FR-8: the newest seq when Edit order opened; null outside it. */
  const [sessionFloor, setSessionFloor] = useState<number | null>(null);
  const history = useMemo(
    () => sessionHistory(listHistory, isArranging ? sessionFloor : null),
    [listHistory, isArranging, sessionFloor],
  );
  /** The latest history, for a step that waits on the refresh to name it. */
  const historyRef = useRef(history);
  useEffect(() => {
    historyRef.current = history;
  }, [history]);

  /**
   * The `seq` an Undo or Redo names (`expectedSeq`): the step the page
   * shows. Just after an edit made here the page knows *that* it can undo but
   * not *which* edit until the refresh lands, so it waits for that — never
   * steps blind, which is what let a stale tab take back another tab's edit.
   *
   * `"nothing"` when the history it now holds has no such step (a refresh
   * after another tab's change can take it away); `"pending"` when the
   * refresh has not named it within `STEP_SEQ_WAIT_MS`.
   */
  const seqToStep = useCallback(
    async (
      direction: "undo" | "redo",
    ): Promise<number | "nothing" | "pending"> => {
      for (let waited = 0; ; waited += STEP_SEQ_POLL_MS) {
        const current = historyRef.current;
        const seq = stepSeq(current, direction);
        if (seq !== null) return seq;
        const possible =
          direction === "undo" ? current.canUndo : current.canRedo;
        if (!possible) return "nothing";
        if (waited >= STEP_SEQ_WAIT_MS) return "pending";
        await new Promise((resolve) => setTimeout(resolve, STEP_SEQ_POLL_MS));
      }
    },
    [],
  );

  const openAdd = useCallback(() => {
    setAddError(null);
    setAddSession((session) => session + 1);
    setAddOpen(true);
  }, []);
  useEffect(() => {
    if (addParam !== "1") return;
    void setAddParam(null);
    if (data.isOwner) openAdd();
  }, [addParam, data.isOwner, openAdd, setAddParam]);

  // F-22 / H-33: Share and Details are L2's sheets, on this page. The share
  // sheet says who can open the link and lets the owner change it (X17's
  // PRIVATE case included), so nothing is copied before the person sees that.
  const [shareOpen, setShareOpen] = useState(false);
  const [detailsOpen, setDetailsOpen] = useState(false);

  /**
   * One step of the list's history. Its toast offers the opposite step, so
   * an Undo by mistake is itself one tap from being taken back.
   */
  const step = useCallback(
    async (direction: "undo" | "redo", expected?: number) => {
      if (steppingRef.current) return;
      steppingRef.current = true;
      const expectedSeq = expected ?? (await seqToStep(direction));
      if (typeof expectedSeq !== "number") {
        steppingRef.current = false;
        const verb = direction === "undo" ? "Undo" : "Redo";
        notify(
          expectedSeq === "nothing"
            ? `Nothing to ${direction} on this list any more.`
            : `Still catching up with your last change. Try ${verb} again.`,
          { tone: "error", id: TIER_LIST_EDIT_TOAST },
        );
        refresh();
        return;
      }
      const result =
        direction === "undo"
          ? await undoAction(data.id, expectedSeq)
          : await redoAction(data.id, expectedSeq);
      steppingRef.current = false;
      if (!result.success) {
        notify(result.error, { tone: "error", id: TIER_LIST_EDIT_TOAST });
        refresh();
        return;
      }
      setHistory(result.history);
      const opposite = direction === "undo" ? "redo" : "undo";
      notify(historyStepMessage(direction, result.applied), {
        id: TIER_LIST_EDIT_TOAST,
        actionLabel: opposite === "redo" ? "Redo" : "Undo",
        // FR-8 / F-195: its accessible name says which row it takes back.
        actionAriaLabel: historyActionLabel(opposite, result.applied),
        // Stays up when tapped: the next step's outcome replaces it in place.
        keepOnAction: true,
        // The opposite step is this very edit: name it, so the toast can
        // only ever reverse what it announced.
        undo: () => void step(opposite, result.applied.seq),
      });
      refresh();
    },
    [data.id, redoAction, refresh, seqToStep, setHistory, undoAction],
  );

  // ⌘Z / ⇧⌘Z (Ctrl on other systems) while arranging, outside text fields
  // and not behind the Add entry sheet, whose own focus owns the keyboard.
  useEffect(() => {
    if (!isArranging || addOpen) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (!(event.metaKey || event.ctrlKey) || event.key.toLowerCase() !== "z")
        return;
      const target = event.target;
      if (
        target instanceof Element &&
        target.closest("input, textarea, [contenteditable='true']") !== null
      ) {
        return;
      }
      const direction = event.shiftKey ? "redo" : "undo";
      if (direction === "undo" ? !history.canUndo : !history.canRedo) return;
      event.preventDefault();
      void step(direction);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [addOpen, history.canRedo, history.canUndo, isArranging, step]);

  /**
   * X16: everything picked goes on as one multi-add — one edit, so the
   * toast's Undo takes all of it back — each in the band your own verdict
   * gives it, Unrated without one.
   */
  const handleAdd = useCallback(
    async (candidates: AddEntryCandidate[], chosenBand?: number) => {
      if (candidates.length === 0) return;
      setAdding(true);
      setAddError(null);
      const result = await addItemsToTierListAction(
        data.id,
        candidates.map((candidate) => ({
          id: candidate.id,
          entityType: candidate.entityType,
          // F-175: the band step's answer places what your rating doesn't.
          band:
            bandForScore(candidate.myScore) === 0 && chosenBand !== undefined
              ? chosenBand
              : bandForScore(candidate.myScore),
        })),
      );
      setAdding(false);
      if (!result.success) {
        setAddError(result.error);
        return;
      }
      setAddOpen(false);
      const message = addedMessage(candidates, result.added, result.skipped);
      if (result.added === 0) {
        notify(message, { id: TIER_LIST_EDIT_TOAST });
        return;
      }
      markEdited();
      // The add's own edit, read back with it: the toast's Undo takes back
      // exactly that, or is not offered (`addedEntriesEditSeq`).
      const editSeq = result.editSeq;
      notify(message, {
        id: TIER_LIST_EDIT_TOAST,
        ...(editSeq === null ? {} : { undo: () => void step("undo", editSeq) }),
      });
      refresh();
    },
    [addItemsToTierListAction, data.id, markEdited, refresh, step],
  );

  const handleEdited = useCallback(() => markEdited(), [markEdited]);
  const handleUndo = useCallback(() => void step("undo"), [step]);

  const isEmpty = data.items.length === 0;
  const noun = (count: number) => entryNoun(data.listType, count);
  const isPlaceList = data.listType === "place";
  const bandCounts = useMemo(() => {
    const counts: Record<number, number> = {};
    for (const item of data.items)
      counts[item.band] = (counts[item.band] ?? 0) + 1;
    return counts;
  }, [data.items]);
  const privacyWord = PRIVACY_WORDS[data.privacy] ?? PRIVACY_WORDS.PRIVATE;

  // ---------------------------------------------------------------------------
  // Where you are: Nearest, Near me and the distances (RSH-23)
  // ---------------------------------------------------------------------------

  const geo = useGeolocation();
  const origin = geo.location;
  const [locationAskOpen, setLocationAskOpen] = useState(false);
  /** What to do once a fix arrives: Near me turns Nearest on. */
  const [pendingNear, setPendingNear] = useState(false);
  useEffect(() => {
    if (origin === null || !pendingNear) return;
    setPendingNear(false);
    setOrder("near");
  }, [origin, pendingNear]);
  /** Asks for your location: the phone's prompt behind the kit's ask. */
  const askForLocation = useCallback(
    (thenNear: boolean) => {
      if (thenNear) setPendingNear(true);
      if (geo.permission === "granted") {
        geo.request();
        return;
      }
      setLocationAskOpen(true);
    },
    [geo],
  );
  const toggleNear = () => {
    feedback("press");
    if (order === "near") {
      setOrder("rank");
      return;
    }
    if (origin !== null) setOrder("near");
    else askForLocation(true);
  };

  // ---------------------------------------------------------------------------
  // The filter (J-27)
  // ---------------------------------------------------------------------------

  const [filterOpen, setFilterOpen] = useState(false);
  const [moreOpen, setMoreOpen] = useState<ReadonlySet<FacetKey>>(
    () => new Set(),
  );
  const filters = filterCount(filter);
  const shownCount = useMemo(
    () =>
      data.items.filter(
        (item) =>
          matchesFilter(item, filter, origin) && matchesQuery(item, query),
      ).length,
    [data.items, filter, origin, query],
  );
  const clearFilters = useCallback(() => {
    feedback("press");
    setFilter(NO_FILTER);
    setQuery("");
  }, []);
  const facetKeys = facetKeysFor(data.listType);
  const groups = useMemo(
    () =>
      facetKeys
        .map((key) => ({ key, options: facetOptions(data.items, key) }))
        .filter((group) => group.options.length > 0),
    [data.items, facetKeys],
  );
  const nearCounts = useMemo(
    () =>
      Object.fromEntries(
        NEAR_RADII.map((radius) => [
          radius,
          data.items.filter((item) => {
            const meters = distanceFrom(item, origin);
            return meters !== null && meters <= radius;
          }).length,
        ]),
      ) as Record<NearRadius, number>,
    [data.items, origin],
  );

  // ---------------------------------------------------------------------------
  // Search, pulled down from the top (LST-6, LST-35)
  // ---------------------------------------------------------------------------

  const [searchOpen, setSearchOpen] = useState(false);
  const pageRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const page = pageRef.current;
    if (page === null || isEmpty) return;
    const scroller =
      page.closest<HTMLElement>("[data-app-scroller]") ??
      document.scrollingElement;
    let from: number | null = null;
    const onStart = (event: TouchEvent) => {
      from =
        (scroller?.scrollTop ?? 0) <= 0
          ? (event.touches[0]?.clientY ?? null)
          : null;
    };
    const onMove = (event: TouchEvent) => {
      if (from === null) return;
      const y = event.touches[0]?.clientY ?? from;
      if (y - from > PULL_TO_SEARCH_PX) {
        from = null;
        feedback("detent");
        setSearchOpen(true);
      }
    };
    // "/" opens it from a keyboard, as on the web at large.
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== "/" || event.metaKey || event.ctrlKey) return;
      const target = event.target;
      if (
        target instanceof Element &&
        target.closest("input, textarea, [contenteditable='true']") !== null
      )
        return;
      // F-92: this list's search, not the app's as well. The app's keys
      // listen further down the path, so the capture phase stops them.
      event.preventDefault();
      event.stopPropagation();
      setSearchOpen(true);
    };
    page.addEventListener("touchstart", onStart, { passive: true });
    page.addEventListener("touchmove", onMove, { passive: true });
    window.addEventListener("keydown", onKey, true);
    return () => {
      page.removeEventListener("touchstart", onStart);
      page.removeEventListener("touchmove", onMove);
      window.removeEventListener("keydown", onKey, true);
    };
  }, [isEmpty]);
  const showSearch = !isEmpty && (searchOpen || query !== "");

  // ---------------------------------------------------------------------------
  // The title folds into the bar on scroll (LST-36)
  // ---------------------------------------------------------------------------

  const titleRef = useRef<HTMLHeadingElement>(null);
  const [folded, setFolded] = useState(false);
  useEffect(() => {
    const title = titleRef.current;
    if (title === null || typeof IntersectionObserver === "undefined") return;
    // F-215 (V3-6): measured against the scroller, less the compact bar's
    // own height, so the bar folds in only once the title has slid under
    // it. Against the viewport less 64px, a title at rest (16–54px) already
    // counted as gone and the bar drew over it on every open. A title not
    // laid out yet (zero height, mid route transition) is not folded.
    const observer = new IntersectionObserver(
      ([entry]) =>
        setFolded(
          entry !== undefined &&
            !entry.isIntersecting &&
            entry.boundingClientRect.height > 0,
        ),
      {
        root: title.closest<HTMLElement>("[data-app-scroller]"),
        rootMargin: `-${COMPACT_BAR_PX}px 0px 0px 0px`,
      },
    );
    observer.observe(title);
    return () => observer.disconnect();
  }, []);

  const [menuOpen, setMenuOpen] = useState(false);
  const moreAction = {
    label: "More for this list: map, share, details",
    icon: More,
    onSelect: () => setMenuOpen(true),
  };
  const canShare = data.privacy !== "PRIVATE" || data.isOwner;
  const startEditOrder = () => {
    setSortOpen(false);
    void setTab("rankings");
    setSessionFloor(newestSeq(listHistory));
    setArranging(true);
  };

  const emptyState = (
    <EmptyState
      illustration={
        <span className="flex size-24 items-center justify-center rounded-full bg-card">
          <Lists
            aria-hidden
            strokeWidth={ICON_STROKE}
            className="size-9 text-glyph"
          />
        </span>
      }
      title="Nothing ranked yet"
      action={
        data.isOwner ? (
          // LST-9: one solid; the tasted list is the quieter way in.
          <div className="flex flex-col items-center gap-3">
            <Button onClick={openAdd}>Add a {noun(1)}</Button>
            <Button variant="outline" onClick={openAdd}>
              Add from what you’ve tasted
            </Button>
          </div>
        ) : undefined
      }
    />
  );

  const board = isEmpty ? (
    emptyState
  ) : (
    <TierListView
      tierListId={data.id}
      items={data.items}
      isOwner={data.isOwner}
      listName={data.name}
      listType={data.listType}
      arranging={isArranging}
      selectedItemId={selectedItemId ?? undefined}
      query={query}
      filter={filter}
      origin={origin}
      order={order}
      onClearSearch={() => setQuery("")}
      onClearFilters={clearFilters}
      onEdited={handleEdited}
      onUndo={handleUndo}
      onAdd={openAdd}
      // F-91: the edit bar draws no Undo / Redo; each move's toast offers
      // Undo, and Cmd-Z / Shift-Cmd-Z step this session's moves (FR-8).
      onDone={() => setArranging(false)}
    />
  );

  const chips = filterChips(filter);

  return (
    <div
      ref={pageRef}
      className="mx-auto flex min-h-full w-full max-w-[800px] flex-col gap-3 sm:px-4"
    >
      {/* FI3-21: the compact bar, pinned to the scroller's top edge once
          the title has scrolled away (h-0 in the column: -mt-4 lifts it into
          the scroller's padding, -top-4 sticks it there, mb-1 hands back the
          rest of the column's gap). */}
      <div className="sticky -top-4 z-20 -mx-4 -mt-4 mb-1 h-0">
        {folded && (
          <div
            data-slot="list-compact-bar"
            className="border-rule border-b bg-background px-4"
          >
            <AppBar
              parent="/tier-lists"
              backLabel="Back to Lists"
              title={
                <p className="t-head m-0 truncate text-center text-ink">
                  {data.name}
                </p>
              }
              actions={[moreAction]}
            />
          </div>
        )}
      </div>
      <div className="-mb-3 flex flex-col">
        <a
          href="#list-actions"
          className="sr-only focus:not-sr-only focus:t-cap focus:self-start focus:rounded-sm focus:bg-card focus:px-3 focus:py-2"
        >
          Skip to the list actions
        </a>
        <a
          href="#list-tabs"
          className="sr-only focus:not-sr-only focus:t-cap focus:self-start focus:rounded-sm focus:bg-card focus:px-3 focus:py-2"
        >
          Skip to the tabs
        </a>
      </div>
      {/* W-10: Back, like every other pushed page, named for where it goes
          (H5-32/H5-64), with the title beside it (FI3-20a): the large title
          is the page's h1 (and the morph target) and wraps, never cut. */}
      <AppBar
        parent="/tier-lists"
        backLabel="Back to Lists"
        title={
          <div className="flex min-w-0 flex-col gap-1">
            {/* B05: the target of TierListCard's title morph (H-7). */}
            <MorphTitle>
              <h1
                ref={titleRef}
                className="t-large m-0 min-w-0 break-words text-ink"
              >
                {data.name}
              </h1>
            </MorphTitle>
            <p className="t-cap tabular m-0 text-ink-2">
              {privacyWord}
              {data.itemCount > 0 &&
                ` · ${data.itemCount} ${noun(data.itemCount)}`}
            </p>
          </div>
        }
        actions={[moreAction]}
      />

      {showSearch && (
        <div className="relative">
          <Search
            aria-hidden
            strokeWidth={ICON_STROKE}
            className="pointer-events-none absolute top-1/2 left-3 size-5 -translate-y-1/2 text-glyph"
          />
          <Input
            type="search"
            aria-label="Search this list"
            value={query}
            placeholder="Search this list"
            autoFocus={query === ""}
            onChange={(event) => setQuery(event.target.value)}
            onBlur={() => {
              if (query === "") setSearchOpen(false);
            }}
            className="h-11 pl-10"
          />
        </div>
      )}

      <Tabs value={tab} className="gap-3">
        <div id="list-tabs" className="flex items-center gap-2">
          {/* The board's segments: a group "Show" of two pressed buttons. */}
          <fieldset className="m-0 flex h-[46px] min-w-0 flex-1 rounded-md border border-edge-2 bg-card p-0">
            <legend className="sr-only">Show</legend>
            {(
              [
                ["rankings", "Ranked"],
                ["insights", "Insights"],
              ] as const
            ).map(([value, word]) => (
              <button
                key={value}
                type="button"
                aria-pressed={tab === value}
                className={TRIGGER}
                onClick={() => {
                  if (tab === value) return;
                  feedback("tick");
                  if (value !== "rankings") setArranging(false);
                  void setTab(value);
                }}
              >
                {word}
              </button>
            ))}
          </fieldset>
          {!isEmpty && !isArranging && tab === "rankings" && (
            <Button
              variant="outline"
              className="h-[46px] shrink-0"
              aria-label={`Arrange: ${ORDER_LABELS[order]}${filters > 0 ? ", some bands hidden" : ""}`}
              onClick={() => {
                feedback("press");
                setSortOpen(true);
              }}
            >
              {ORDER_LABELS[order]}
              <ChevronDown aria-hidden strokeWidth={ICON_STROKE} />
            </Button>
          )}
        </div>
        <TabsContent value="rankings" className="flex flex-col gap-3">
          {!isArranging && chips.length > 0 && (
            // RSH-21: what is on, and how many it leaves.
            <fieldset className="-mx-4 m-0 flex min-w-0 items-center gap-2 overflow-x-auto border-0 px-4 py-0.5">
              <legend className="sr-only">Filters on</legend>
              <span className="t-cap tabular shrink-0 text-ink-2">
                {shownCount} of {data.items.length}
              </span>
              {chips.map((chip) => (
                <FilterChip
                  key={`${chip.key}:${chip.value}`}
                  selected
                  aria-label={`Remove the filter ${chip.label}`}
                  onClick={() =>
                    setFilter((current) =>
                      withoutChip(current, chip.key, chip.value),
                    )
                  }
                >
                  <span className="inline-flex items-center gap-1.5">
                    {chip.label}
                    <Close
                      aria-hidden
                      strokeWidth={ICON_STROKE}
                      className="size-4 text-ink-2"
                    />
                  </span>
                </FilterChip>
              ))}
            </fieldset>
          )}
          {board}
        </TabsContent>
        <TabsContent value="insights">
          <TierListInsightsPanel
            insights={insightsData}
            grounded={{ tierListId: data.id, isOwner: data.isOwner }}
            noun={noun(2)}
            entries={data.items}
            add={
              data.isOwner
                ? { label: `Add a ${noun(1)}`, onAdd: openAdd }
                : null
            }
            onShowBand={(band) => {
              setFilter({ ...NO_FILTER, picked: { band: [String(band)] } });
              void setTab("rankings");
            }}
          />
        </TabsContent>
      </Tabs>

      {/* LST-3: the thumb-zone dock, opaque: Filter, Near me, and the
          one primary, Add. Edit order lives in Arrange (LST-26). A bar of
          its own at the foot of the page, flush on the tab bar (FI3-20b),
          even when a filter leaves nothing above it (FI3-8). */}
      {tab === "rankings" && !isEmpty && !isArranging && (
        <ActionBar
          id="list-actions"
          role="toolbar"
          aria-label="List actions"
          // Three buttons in a 358 phone row: 16 px glyphs, tight
          // padding, and Add takes what is left; opaque, so rows never show
          // through it (LST-3). Sticky past the scroller's 16 px padding
          // (-bottom-4, -mb-4) and out to its edges, with a hairline top.
          className="sticky -bottom-4 -mx-4 -mb-4 mt-auto w-auto max-w-none gap-1.5 rounded-none border-rule border-t bg-background! px-4 py-1.5 [&>[data-slot=button]]:gap-1.5 [&>[data-slot=button]]:px-3"
        >
          <Button
            variant="outline"
            aria-label={filters > 0 ? `Filter, ${filters} on` : "Filter"}
            aria-pressed={filters > 0}
            className={cn(
              "flex-none!",
              filters > 0 && "border-ink bg-sel text-ink",
            )}
            onClick={() => {
              feedback("press");
              setFilterOpen(true);
            }}
          >
            {filters === 0 && (
              <Filter
                aria-hidden
                strokeWidth={ICON_STROKE}
                className="size-4"
              />
            )}
            Filter
            {filters > 0 && (
              <span className="tabular text-ink-2">{filters}</span>
            )}
          </Button>
          {isPlaceList && (
            <Button
              variant="outline"
              aria-pressed={order === "near"}
              aria-label={
                origin === null
                  ? "Near me: asks for your location"
                  : order === "near"
                    ? "Near me: on"
                    : "Near me"
              }
              className={cn(
                "flex-none!",
                order === "near" && "border-ink bg-sel text-ink",
              )}
              onClick={toggleNear}
            >
              <MyLocation
                aria-hidden
                strokeWidth={ICON_STROKE}
                className="size-4"
              />
              Near me
            </Button>
          )}
          {canArrange && (
            <Button className="min-w-0 flex-1!" onClick={openAdd}>
              <Add aria-hidden strokeWidth={ICON_STROKE} className="size-4" />
              Add a {noun(1)}
            </Button>
          )}
        </ActionBar>
      )}

      {/* LST-1 / LST-38: the list's own acts, in its "⋯" sheet. */}
      <BottomSheet
        open={menuOpen}
        onOpenChange={setMenuOpen}
        title="This list"
        hideTitle
      >
        <div className="flex flex-col pb-2">
          <h2 className="t-title m-0 pb-2 font-light break-words text-ink">
            {data.name}
          </h2>
          {/* L40: a place list opens on the map, filtered to it. */}
          {isPlaceList && (
            <Link
              href={`/map?list=${encodeURIComponent(data.id)}`}
              underline="none"
              onClick={() => feedback("press")}
              className={SHEET_ROW}
            >
              <MapIcon
                aria-hidden
                strokeWidth={ICON_STROKE}
                className="size-6 text-ink-2"
              />
              <span className="t-body flex min-h-14 flex-1 items-center">
                Show on the map
              </span>
              <ChevronRight
                aria-hidden
                strokeWidth={ICON_STROKE}
                className="size-5 text-glyph"
              />
            </Link>
          )}
          {/* X17: a PRIVATE list's owner still gets Share, which says how
              to make the list shareable instead of handing out a link only
              they can open. */}
          {canShare && (
            <button
              type="button"
              className={SHEET_ROW}
              onClick={() => {
                feedback("press");
                setMenuOpen(false);
                setShareOpen(true);
              }}
            >
              <ShareOut
                aria-hidden
                strokeWidth={ICON_STROKE}
                className="size-6 text-ink-2"
              />
              <span className="t-body flex min-h-14 flex-1 items-center border-line border-t">
                Share
              </span>
            </button>
          )}
          {data.isOwner && (
            <button
              type="button"
              className={SHEET_ROW}
              onClick={() => {
                feedback("press");
                setMenuOpen(false);
                setDetailsOpen(true);
              }}
            >
              <Edit
                aria-hidden
                strokeWidth={ICON_STROKE}
                className="size-6 text-ink-2"
              />
              <span className="flex min-h-14 flex-1 items-center justify-between gap-3 border-line border-t">
                <span className="t-body">Details</span>
                <span className="t-cap text-ink-2">
                  Name, note, who sees it
                </span>
              </span>
            </button>
          )}
        </div>
      </BottomSheet>

      {/* LST-26: Arrange is how the rows are ordered, and the way into
          Edit order. Narrowing the rows is the Filter's. */}
      <BottomSheet open={sortOpen} onOpenChange={setSortOpen} title="Arrange">
        <div className="flex flex-col pb-2">
          <div role="listbox" aria-label="Arrange by" className="flex flex-col">
            {ordersFor(data.listType).map((value) => {
              const on = order === value;
              return (
                <button
                  key={value}
                  type="button"
                  role="option"
                  aria-selected={on}
                  className={cn(SHEET_ROW, "justify-between")}
                  onClick={() => {
                    feedback("tick");
                    setSortOpen(false);
                    if (value === "near" && origin === null) {
                      askForLocation(true);
                      return;
                    }
                    setOrder(value);
                  }}
                >
                  <span className="t-body">{ORDER_LABELS[value]}</span>
                  <span
                    aria-hidden
                    // KIT: a 22 px trailing radio, its ring ink-3 (edge-2
                    // fails 3:1 on card); selected, an act fill and a 12 px
                    // check in on-act.
                    className={cn(
                      "flex size-[22px] shrink-0 items-center justify-center rounded-full",
                      on
                        ? "bg-primary text-primary-foreground"
                        : "border-[1.5px] border-ink-3",
                    )}
                  >
                    {on && <Check strokeWidth={3} className="size-3" />}
                  </span>
                </button>
              );
            })}
          </div>
          {canArrange && !isEmpty && (
            <button
              type="button"
              // W3-5 / F-165: a 3:1 outline (the old `line` hairline was 1.6:1).
              data-slot="arrange-edit-order"
              className={cn(
                SHEET_ROW,
                "mt-3 rounded-md border border-edge-2 px-3",
              )}
              onClick={() => {
                feedback("press");
                startEditOrder();
              }}
            >
              <Arrange
                aria-hidden
                strokeWidth={ICON_STROKE}
                className="size-6 text-act-ink"
              />
              <span className="t-body">Edit order</span>
            </button>
          )}
        </div>
      </BottomSheet>

      {/* J-27: the Filter sheet. A group's chips are ORed, groups ANDed;
          it applies as you tap, and the footer says what it leaves. */}
      <BottomSheet
        open={filterOpen}
        onOpenChange={setFilterOpen}
        title="Filter"
        snapPoints={["full"]}
        footer={
          // F-154 (FI3-22): solid "Show n places" once something is
          // picked; with nothing picked, an outlined "Done".
          <Button
            variant={filters > 0 ? "default" : "outline"}
            className="w-full"
            onClick={() => {
              feedback("primary");
              setFilterOpen(false);
            }}
          >
            {filters > 0 ? `Show ${shownCount} ${noun(shownCount)}` : "Done"}
          </Button>
        }
      >
        <div className="flex flex-col gap-4 pb-2">
          {filters > 0 && (
            <Button
              variant="ghost"
              className="-mt-2 self-end text-act-ink"
              onClick={clearFilters}
            >
              Clear
            </Button>
          )}
          {isPlaceList && (
            <fieldset className="m-0 flex flex-col gap-2 border-0 p-0">
              <legend className="sr-only">Near me</legend>
              <p aria-hidden className="t-cap m-0 text-ink-2">
                Near me
              </p>
              {origin === null ? (
                <Button
                  variant="outline"
                  className="self-start"
                  onClick={() => askForLocation(false)}
                >
                  <MyLocation aria-hidden strokeWidth={ICON_STROKE} />
                  Use my location
                </Button>
              ) : (
                <div className="flex flex-wrap gap-2">
                  {NEAR_RADII.map((radius) => (
                    <FilterChip
                      key={radius}
                      selected={filter.near === radius}
                      count={nearCounts[radius]}
                      aria-label={`${nearLabel(radius)}, ${nearCounts[radius]} ${noun(nearCounts[radius])}${filter.near === radius ? ", on" : ""}`}
                      onClick={() =>
                        setFilter((current) => ({
                          ...current,
                          near: current.near === radius ? null : radius,
                        }))
                      }
                    >
                      {nearLabel(radius)}
                    </FilterChip>
                  ))}
                </div>
              )}
            </fieldset>
          )}
          {groups.map(({ key, options }) => {
            const all = moreOpen.has(key) || options.length <= GROUP_CHIPS + 1;
            const shown = all ? options : options.slice(0, GROUP_CHIPS);
            const picked = filter.picked[key] ?? [];
            return (
              <fieldset
                key={key}
                className="m-0 flex flex-col gap-2 border-0 p-0"
              >
                <legend className="sr-only">{FACET_TITLES[key]}</legend>
                <p aria-hidden className="t-cap m-0 text-ink-2">
                  {FACET_TITLES[key]}
                </p>
                <div className="flex flex-wrap gap-2">
                  {shown.map((option) => {
                    const on = picked.includes(option.value);
                    return (
                      <FilterChip
                        key={option.value}
                        selected={on}
                        count={option.count}
                        icon={
                          key === "band" && Number(option.value) > 0 ? (
                            <BandMarker
                              band={Number(option.value) as RankedBand}
                            />
                          ) : undefined
                        }
                        aria-label={`${option.label}, ${option.count} ${noun(option.count)}${on ? ", on" : ""}`}
                        onClick={() =>
                          setFilter((current) =>
                            toggleFacet(current, key, option.value),
                          )
                        }
                      >
                        {option.label}
                      </FilterChip>
                    );
                  })}
                  {!all && (
                    <FilterChip
                      selected={false}
                      onClick={() =>
                        setMoreOpen((current) => new Set(current).add(key))
                      }
                    >
                      {options.length - GROUP_CHIPS} more
                    </FilterChip>
                  )}
                </div>
              </fieldset>
            );
          })}
        </div>
      </BottomSheet>

      <PermissionRequest
        open={locationAskOpen}
        onOpenChange={(open) => {
          setLocationAskOpen(open);
          if (!open && origin === null) setPendingNear(false);
        }}
        kind="location"
        state={geo.permission === "denied" ? "off" : "ask"}
        onAction={() => {
          setLocationAskOpen(false);
          if (geo.permission !== "denied") geo.request();
        }}
        onQuiet={() => {
          setLocationAskOpen(false);
          setPendingNear(false);
          if (geo.permission !== "denied") geo.dismiss();
        }}
      />

      {canShare && (
        <ListShareSheet
          open={shareOpen}
          onOpenChange={setShareOpen}
          tierListId={data.id}
          name={data.name}
          privacy={data.privacy}
        />
      )}
      {data.isOwner && (
        <ListDetailsSheet
          open={detailsOpen}
          onOpenChange={setDetailsOpen}
          tierList={data}
          viewerId={data.createdById}
        />
      )}

      <AddEntryModal
        key={addSession}
        open={addOpen}
        onClose={() => setAddOpen(false)}
        onAdd={(candidates, band) => void handleAdd(candidates, band)}
        bandCounts={bandCounts}
        busy={adding}
        error={addError}
        listType={data.listType}
        listName={data.name}
        onList={onList}
        tierListId={data.id}
      />
    </div>
  );
}
