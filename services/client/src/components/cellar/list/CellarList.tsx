"use client";

import { Factory, SquareCheck } from "lucide-react";
import { parseAsArrayOf, parseAsString, useQueryState } from "nuqs";
import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  useTransition,
} from "react";
import { IconButton } from "@/components/app/IconButton";
import {
  Arrange,
  ChevronRight,
  Document,
  Edit,
  More,
  ShareOut,
} from "@/components/app/icons";
import { Link } from "@/components/app/Link";
import { notify } from "@/components/app/notify";
import { AnchoredSheet } from "@/components/app/overlays/AnchoredSheet";
import { useListSelection } from "@/components/app/overlays/list-selection";
import { useOnline } from "@/components/app/overlays/OfflineStrip";
import {
  QuickLook,
  type QuickLookItem,
} from "@/components/app/overlays/QuickLook";
import { formatKitScore, Stars } from "@/components/app/parts/Stars";
import { SCROLLER_SELECTOR } from "@/components/app/TabBar";
import { useNavigate } from "@/components/app/useNavigate";
import { batchState, canResumeBatch } from "@/components/batch/batch-words";
import { importHref } from "@/components/capture/add/cold-add";
import { LANDED_PARAM, parseLanded } from "@/components/capture/batch/landing";
import type { ApiItemType } from "@/components/cellar-api/itemTypes";
import { ToFinishRow } from "@/components/drafts/ToFinishRow";
import { RatePourProvider } from "@/components/pour/rate-pour";
import type { HeaderSearchConfig } from "@/components/search/HeaderSearch";
import { Button } from "@/components/ui/button";
import { breakpointUp, useMediaQuery } from "@/hooks/useMediaQuery";
import { now as clockNow } from "@/lib/clock";
import { feedback } from "@/lib/feedback";
import { type ShareCapabilities, shareLink } from "@/lib/share/share-link";
import { cn } from "@/lib/utils";
import { EditCellarSheet, openAfterClose } from "../CellarForm";
import { CELLAR_STATUSES, type CellarStatus } from "../cellarItemsQuery";
import { ArrangeSheet } from "./ArrangeSheet";
import { BottlePane, BottlePhoto } from "./BottlePane";
import {
  accessLine,
  CellarAccess,
  type CellarAccessProps,
} from "./CellarAccess";
import { HeldBeforeProvider } from "./held-before";
import { type JumpLetter, JumpSheet } from "./JumpSheet";
import { sectionId, type ListView as View } from "./ListBody";
import { CompactBar, ListDeskHeader, ListTitle } from "./ListHeader";
import { ListNothing } from "./ListNothing";
import { ListShown } from "./ListShown";
import { ShelfHrefContext, ShelfVisitorContext, tileId } from "./ListTile";
import { ListFilters, ListToolbar } from "./ListToolbar";
import {
  type Arrangement,
  addedTodayOf,
  allCountLine,
  arrange,
  arrangementOf,
  bottleTotal,
  cellarNoun,
  DEFAULT_ARRANGEMENT,
  filterBottles,
  formatCount,
  hasDrinkBy,
  hasLocations,
  hasSharedStyle,
  isFiltered,
  type ListBottle,
  type ListCellar,
  type ListFilter,
  type ListSection,
  letterOf,
  lettersOf,
  makerHitOf,
  NO_FILTER,
  OTHERS_KEY,
  onlyThese,
  openTotal,
  parseArrangement,
  parseListFilter,
  shelfCountLine,
  shelfItemHref,
  shelvesOf,
  shownLine,
  stripCounts,
  wineStyleCounts,
  withOwnerNotes,
} from "./model";
import { DiaryPicksContext, type DiaryTiles } from "./pick-context";
import { bottlesIn, type Pick, type PickTile, pickTileOf } from "./picks";
import { ListOverlayContext, useBottleKeyWrites, useListOverlay } from "./rate";
import { SelectActions } from "./SelectActions";
import { SelectBar } from "./SelectBar";
import {
  AllButton,
  SelectDock,
  SelectHead,
  SelectWorking,
} from "./SelectPhone";
import { EarlierBatch, hasOwnLine, SelectResult } from "./SelectResult";
import {
  ALL_SHELF_KEYS,
  FRIEND_SHELF_KEYS,
  PickEscape,
  SHELF_KEYS,
  ShelfKeys,
} from "./ShelfKeys";
import {
  columnLabel,
  sortSections,
  type TableSort,
  tableSortOf,
} from "./ShelfTable";
import { movingWords, selectedWords } from "./select-words";
import { useFinishedPicks } from "./useFinishedPicks";
import { useKeepPlace } from "./useKeepPlace";
import { useListAdd } from "./useListAdd";
import { usePicks } from "./usePicks";
import { usePutBack } from "./usePutBack";
import { useSecondTap } from "./useSecondTap";
import { MOST_BOTTLES, useSelectActs } from "./useSelectActs";
import { useSelectLayer } from "./useSelectLayer";
import { STAYED_PARAM, stayedHref, useStayed } from "./useStayed";

/** What the list is of: one cellar, or every cellar of yours. */
export type ListSource =
  | { kind: "cellar"; id: string; name: string }
  | {
      kind: "all";
      /** Your cellars in the order Cellars lists them. */
      cellars: readonly ListCellar[];
    };

export type CellarListProps = {
  source: ListSource;
  /** Every tile the server read (the cellar, or a search in it). */
  bottles: readonly ListBottle[];
  /** The header's count: bottles in the cellar (In cellar). */
  bottleCount: number;
  capped: boolean;
  search: string;
  status: CellarStatus;
  statusCounts: Record<CellarStatus, number>;
  needsDetails?: number;
  /** The owner or a co-owner: the header's Edit. */
  canEdit: boolean;
  /** A friend's shelf: the owner's name, for the subhead (CEL-42). */
  ownerName?: string | null;
  /**
   * The cellar holds nothing (CEL-38): no count, search, sort, toggle or
   * strip; `body` is the empty frame.
   */
  empty?: boolean;
  /** In place of the list: the Finished diary, or the empty cellar. */
  body?: React.ReactNode;
  /** "Lagavulin is in Bar Cart" under a search. */
  elsewhere?: React.ReactNode;
  /** The kinds the cellar holds: its count's noun (F-161) and no-match words. */
  kinds?: readonly ApiItemType[];
  /**
   * The whole cellar's open bottles, read beside a search (whose tiles are
   * only the matches), so the summary keeps "· N open" (W2-11).
   */
  openCount?: number | null;
  /** CELLAR-21: who can look; null on a friend's shelf. */
  privacy?: CellarAccessProps["privacy"];
  /** Where the cellar is, when the viewer may see that place. */
  place?: string | null;
};

/** CELLAR-27: the view last chosen on this device, for every cellar. */
const NO_PICKS: readonly Pick[] = [];

const VIEW_KEY = "ca.cellar.view";
const readView = (): View | null => {
  try {
    const kept = window.localStorage.getItem(VIEW_KEY);
    return kept === "rows" || kept === "tiles" ? kept : null;
  } catch {
    return null;
  }
};
const keepView = (view: View) => {
  try {
    window.localStorage.setItem(VIEW_KEY, view);
  } catch {
    // No storage: the address still holds it.
  }
};

/** The longest name two lines hold beside a phone's Select and ⋯ (A391). */
const NAME_BESIDE_SELECT = 26;

/** V3-13: the arrangement last chosen in the sheet, kept as the view is. */
const SORT_KEY = "ca.cellar.sort";
/** All bottles keeps its own: By cellar is there alone. */
const ALL_SORT_KEY = "ca.all.sort";
const readSort = (key: string): Arrangement | null => {
  try {
    const kept = window.localStorage.getItem(key);
    return kept === null ? null : parseArrangement(kept);
  } catch {
    return null;
  }
};
const keepSort = (key: string, sort: Arrangement) => {
  try {
    window.localStorage.setItem(key, sort);
  } catch {
    // No storage: the address still holds it.
  }
};

/**
 * The header search on a shelf: the Cellars scope (MC-header, F-73); its
 * placeholder and `onQuery` are the shelf's own (F-211).
 */
const HEADER_SEARCH = {
  scope: "cellars",
} as const satisfies HeaderSearchConfig;

/**
 * F-71: Share on your shelf hands its link to the share sheet, or copies it.
 * Who can open it is the cellar's privacy, so the toast says so.
 */
export async function shareCellar(
  cellarId: string,
  cellarName: string,
  nav: ShareCapabilities = navigator,
): Promise<void> {
  feedback("press");
  const url = `${window.location.origin}/cellars/${cellarId}/items`;
  const outcome = await shareLink({ url, title: cellarName }, nav);
  if (outcome === "copied") {
    notify("Link copied", {
      description: "Who can open it follows the cellar's privacy",
    });
  } else if (outcome === "failed") {
    notify("Couldn't share it", { tone: "error", description: url });
  }
}

/** The selection's id for a tile (MC-sel). */
const keyOfBottle = (bottle: ListBottle): string => bottle.key;

/** Search results by meaning sit under a "Similar" header (Shelves ruling 6). */
const splitByMatch = (sections: ListSection[]): ListSection[] =>
  sections.flatMap((section) => {
    const exact = section.bottles.filter((b) => b.match !== "MEANING");
    const similar = section.bottles.filter((b) => b.match === "MEANING");
    if (similar.length === 0 || section.title !== undefined) return [section];
    return [
      ...(exact.length > 0
        ? [{ ...section, bottles: exact, count: bottleTotal(exact) }]
        : []),
      {
        key: `${section.key}:similar`,
        title: "Similar",
        count: bottleTotal(similar),
        average: null,
        bottles: similar,
      },
    ];
  });

/**
 * The cellar list (C1; combined/Cellar-flow, areas/Cellars-Shelves,
 * desktop/Cellar): a sticky top (back, name, bottles, Edit, tiles or rows;
 * the search and Arrange; the Open and kind counts), the Needs-details
 * count, then the bottles as the Arrange sheet says. Hold a tile to peek
 * (quick look); from `md` a click opens the 440 pane beside the grid and the
 * keys move a selection.
 */
export function CellarList({
  source,
  bottles: given,
  bottleCount,
  capped,
  search,
  status,
  statusCounts,
  needsDetails = 0,
  canEdit,
  ownerName,
  empty: cellarEmpty = false,
  body,
  elsewhere,
  kinds = [],
  openCount = null,
  privacy = null,
  place = null,
}: CellarListProps) {
  // R-451: a list that has had bottles while it was open is not empty "yet".
  const [held, setHeld] = useState({ shelf: false, finished: false });
  const shelfHeld = held.shelf || statusCounts["in-cellar"] > 0;
  const finishedHeld = held.finished || statusCounts.finished > 0;
  if (shelfHeld !== held.shelf || finishedHeld !== held.finished)
    setHeld({ shelf: shelfHeld, finished: finishedHeld });
  const heldBefore =
    status === "finished" ? finishedHeld : shelfHeld || finishedHeld;
  const all = source.kind === "all";
  const cellarId = all ? null : source.id;
  const title = all ? "All bottles" : source.name;
  const desktop = useMediaQuery(breakpointUp("md"));
  const navigate = useNavigate();
  // H5-111: a friend's shelf never shows the viewer's own notes as the
  // owner's.
  const read = useMemo(
    () => (canEdit ? given : withOwnerNotes(given)),
    [canEdit, given],
  );
  // The page's bottles with the keys' writes drawn before the server answers.
  const overlay = useListOverlay(read);
  const bottles = overlay.bottles;
  const { set: overlaySet, settle: overlaySettle, drop: overlayDrop } = overlay;
  const overlayWrites = useMemo(
    () => ({ set: overlaySet, settle: overlaySettle, drop: overlayDrop }),
    [overlaySet, overlaySettle, overlayDrop],
  );
  const [pending, startTransition] = useTransition();

  // Server state: a search and the Show segment fetch again.
  const [, setSearch] = useQueryState(
    "search",
    parseAsString.withDefault("").withOptions({
      shallow: false,
      startTransition,
    }),
  );
  const [, setStatus] = useQueryState(
    "status",
    parseAsString.withOptions({ shallow: false, startTransition }),
  );
  // Client state: arranging and filtering what is already here.
  const [sortParam, setSortParam] = useQueryState("sort", parseAsString);
  const [viewParam, setViewParam] = useQueryState("view", parseAsString);
  const [typesParam, setTypesParam] = useQueryState(
    "types",
    parseAsArrayOf(parseAsString).withDefault([]),
  );
  const [openParam, setOpenParam] = useQueryState("open", parseAsString);
  const [styleParam, setStyleParam] = useQueryState("style", parseAsString);
  // MC-landed (L25): a batch or import that just landed marks its rows.
  const [landedParam] = useQueryState(LANDED_PARAM, parseAsString);
  const landed = useMemo(() => parseLanded(landedParam), [landedParam]);

  // What this shelf has nothing for. CELLAR-9, CELLAR-10: the owner's own
  // locations and dates. V3-12: varieties that no two bottles share.
  const without = useMemo<Arrangement[]>(
    () => [
      // A place in a cellar says nothing across cellars; By cellar sorts by it.
      ...(!all && canEdit && hasLocations(bottles)
        ? []
        : (["location"] as const)),
      ...(all ? [] : (["cellar"] as const)),
      ...(canEdit && hasDrinkBy(bottles) ? [] : (["drink-by"] as const)),
      ...(hasSharedStyle(bottles) ? [] : (["style"] as const)),
    ],
    [all, canEdit, bottles],
  );
  // V3-13: the address, else the arrangement kept on this device, where this
  // shelf offers it. A batch that just landed is shown on the plain shelf.
  const [keptSort, setKeptSort] = useState<Arrangement | null>(null);
  const sortKey = all ? ALL_SORT_KEY : SORT_KEY;
  useLayoutEffect(() => setKeptSort(readSort(sortKey)), [sortKey]);
  const fallback: Arrangement =
    keptSort === null || landed.length > 0 || without.includes(keptSort)
      ? DEFAULT_ARRANGEMENT
      : keptSort;
  const asked = sortParam === null ? fallback : parseArrangement(sortParam);
  const arrangement =
    asked === (all ? "location" : "cellar") ? DEFAULT_ARRANGEMENT : asked;
  // Only the server can order by activity, and it reads the address.
  const askActivity = sortParam === null && fallback === "activity";
  useEffect(() => {
    if (!askActivity) return;
    void setSortParam("activity", { shallow: false, startTransition });
  }, [askActivity, setSortParam]);
  // CELLAR-27: the address, else the view kept on this device (read after
  // hydration, before the paint: the server can't know it).
  const [keptView, setKeptView] = useState<View | null>(null);
  useLayoutEffect(() => setKeptView(readView()), []);
  const view: View =
    viewParam === "rows" || viewParam === "tiles"
      ? viewParam
      : (keptView ?? "tiles");
  const linkOf = useCallback(
    // The item page's Previous and Next walk one cellar, so a link from All
    // bottles carries none.
    (href: string) =>
      cellarId === null ? href : shelfItemHref(href, cellarId, arrangement),
    [cellarId, arrangement],
  );
  const filter = useMemo(
    () => parseListFilter(typesParam, openParam, styleParam),
    [typesParam, openParam, styleParam],
  );
  const filtered = isFiltered(filter);
  const searching = search.trim() !== "";

  // Activity is the server's order (CEL-26): to it or from it reads again.
  // `kept`: chosen in the sheet, so remembered; a jump or See all is not.
  const setArrangement = (next: Arrangement, kept = false) => {
    if (kept) {
      keepSort(sortKey, next);
      setKeptSort(next);
    }
    // The one in use, chosen again over a column's sort (DESK-41).
    setTableSort(null);
    void setSortParam(
      // Named when the kept one would stand in for an empty address.
      next === DEFAULT_ARRANGEMENT && (kept || fallback === DEFAULT_ARRANGEMENT)
        ? null
        : next,
      next === "activity" || arrangement === "activity"
        ? { shallow: false, startTransition }
        : undefined,
    );
  };
  const setFilter = (next: ListFilter) => {
    void setOpenParam(next.open ? "1" : null);
    void setTypesParam(next.type === null ? null : [next.type]);
    void setStyleParam(next.type === "WINE" ? next.style : null);
  };
  const setView = (next: View) => {
    keepView(next);
    setKeptView(next);
    void setViewParam(next === "rows" ? "rows" : null);
  };

  // Select: the ticked bottles, and what a stopped act left of them. Under
  // "See them", the bottles an Undo left where they are.
  const [picking, setPicking] = useState<ReadonlyMap<string, Pick> | null>(
    null,
  );
  const [only, setOnly] = useState<ReadonlySet<string> | null>(null);
  const [stayedParam, setStayedParam] = useQueryState(
    STAYED_PARAM,
    parseAsString,
  );
  const stayed = useStayed(all ? stayedParam : null);
  const narrow = only ?? stayed.ids;

  const shown = useMemo(
    () =>
      narrow === null
        ? filterBottles(bottles, filter)
        : bottles
            .filter((b) =>
              (b.bottleIds ?? [b.key]).some((id) => narrow.has(id)),
            )
            .map((b) => onlyThese(b, narrow)),
    [bottles, filter, narrow],
  );
  const counts = useMemo(
    () => stripCounts(bottles, { type: filter.type, open: filter.open }, kinds),
    [bottles, filter.type, filter.open, kinds],
  );
  const wineStyles = useMemo(
    () => (filter.type === "WINE" ? wineStyleCounts(bottles, filter.open) : []),
    [bottles, filter.type, filter.open],
  );
  // The "Added today" rail (ADD-67, RSH-3) over the plain A–Z shelf; the
  // day is read after mount (H-43: no server clock in the first paint).
  const [now, setNow] = useState<number | null>(null);
  useEffect(() => setNow(clockNow()), []);
  const addedToday = useMemo(() => {
    if (searching || filtered || arrangement !== "a-z") return [];
    // Select-phone: each bottle is on show once, with one box.
    if (picking !== null || narrow !== null) return [];
    // START-15: when that is every bottle, the shelf alone says it.
    const some = (list: ListBottle[]) =>
      list.length === bottles.length ? [] : list;
    if (landed.length > 0) {
      const ids = new Set(landed);
      const hit = bottles.filter(
        (b) => ids.has(b.key) || (b.bottleIds ?? []).some((id) => ids.has(id)),
      );
      if (hit.length > 0) return some(hit);
    }
    return now === null ? [] : some(addedTodayOf(bottles, now));
  }, [now, searching, filtered, arrangement, bottles, landed, picking, narrow]);
  const cellars = all ? source.cellars : undefined;
  const sections = useMemo(
    () =>
      splitByMatch(
        arrange(
          shown,
          arrangement === "shelves" ? "a-z" : arrangement,
          cellars,
        ),
      ).flatMap((section) => {
        if (filter.open) {
          // Under Open a head counts the open ones, and a place whose own
          // bottles are all sealed has nothing to show.
          const open = section.bottles.filter((b) => openTotal([b]) > 0);
          return open.length === 0
            ? []
            : [{ ...section, bottles: open, count: openTotal(open) }];
        }
        return [
          addedToday.length > 0 && section.key === "all"
            ? { ...section, title: "A to Z" }
            : section,
        ];
      }),
    [shown, arrangement, cellars, addedToday.length, filter.open],
  );
  // Cellars-desktop `table`: the rows view from `md`, sorted by its heads.
  const tableOn = desktop && view === "rows";
  const [tableSortGiven, setTableSort] = useState<TableSort | null>(null);
  // A new arrangement is a new order: the heads follow it again.
  // biome-ignore lint/correctness/useExhaustiveDependencies: reset on change
  useEffect(() => setTableSort(null), [arrangement]);
  const impliedSort = tableSortOf(arrangement);
  const tableSort = tableSortGiven ?? impliedSort;
  const shownSections = useMemo(
    () => (tableOn ? sortSections(sections, tableSort) : sections),
    [tableOn, sections, tableSort],
  );
  const shelves = useMemo(
    () =>
      arrangement === "shelves" &&
      !searching &&
      !tableOn &&
      picking === null &&
      narrow === null
        ? shelvesOf(shown, filter.open)
        : null,
    [shown, filter.open, arrangement, searching, tableOn, picking, narrow],
  );

  /** Tiles in screen order: what peek swipes through and the keys walk. */
  const order = useMemo(() => {
    const seen = new Set<string>();
    const list: ListBottle[] = [];
    const all =
      shelves === null
        ? shownSections.flatMap((s) => s.bottles)
        : shelves.flatMap((s) => s.bottles);
    for (const bottle of all) {
      if (seen.has(bottle.key)) continue;
      seen.add(bottle.key);
      list.push(bottle);
    }
    return list;
  }, [shownSections, shelves]);
  const byKey = useMemo(
    () =>
      new Map(order.map((bottle, index) => [bottle.key, { bottle, index }])),
    [order],
  );

  // Quick look (phone); the selection and the 440 pane (desktop, MC-sel).
  const [peek, setPeek] = useState<number | null>(null);
  const sel = useListSelection({
    items: order,
    getId: keyOfBottle,
    enabled: desktop && order.length > 0,
    onOpenPage: (bottle) => navigate.push(linkOf(bottle.href)),
    // FR-2 (F-74, F-143): Enter opens the selected bottle's page, as the
    // board draws, and Space peeks in the pane (ShelfKeys toggles it); the
    // keys dialog lists the same.
    enter: "page",
    // F-277: the tiles take no row ref; the hook finds each by its id, so
    // focus follows J/K, a tabbed-to tile is the ring's, and Esc hands
    // focus back to the tile the pane showed.
    rowElement: (key) => document.getElementById(tileId(key)),
  });
  const selected = sel.selectedId;
  const paneBottle = sel.selected;
  const keyWrites = useBottleKeyWrites(paneBottle, overlay);
  // The pane opening narrows the grid: keep its bottle's tile or row in view.
  // The hook keeps the keys' own moves in view. Never on selection alone: a
  // press selects a tile as it takes focus, and a tile that moved before the
  // release lost the click, so its pane did not open (H-67).
  const selectedNow = useRef(selected);
  selectedNow.current = selected;
  useEffect(() => {
    if (!sel.paneOpen || selectedNow.current === null) return;
    document
      .getElementById(tileId(selectedNow.current))
      ?.scrollIntoView?.({ block: "nearest" });
  }, [sel.paneOpen]);

  const finishedView = status === "finished";
  const canPick = canEdit && !cellarEmpty;
  const { closePane } = sel;
  // The Finished diary draws its own rows and says what they are.
  const [diary, setDiary] = useState<DiaryTiles | null>(null);
  const putBack = usePutBack(diary);
  const isBack = putBack.hides;
  const inDiary = useCallback(
    (tile: PickTile) =>
      !isBack(tile) &&
      (only === null || tile.bottles.some((b) => only.has(b.id))),
    [isBack, only],
  );
  const pickTiles = useMemo<readonly PickTile[]>(
    () =>
      finishedView
        ? (diary?.tiles ?? []).filter(inDiary)
        : order.map((b) => pickTileOf(b, cellarId)),
    [finishedView, diary, inDiary, order, cellarId],
  );
  const known = useMemo(() => {
    const tiles = finishedView
      ? pickTiles
      : bottles.map((b) => pickTileOf(b, cellarId));
    return new Map(bottlesIn(tiles).map((b) => [b.id, b]));
  }, [finishedView, pickTiles, bottles, cellarId]);
  // The whole list was read, and it isn't in it: moved or poured elsewhere.
  const gone = useCallback(
    (pick: Pick) =>
      !searching && !finishedView && (status === "all" || !pick.finished),
    [searching, finishedView, status],
  );
  const root = useRef<HTMLDivElement | null>(null);
  const notePlace = useKeepPlace(root, picking !== null);
  const picks = usePicks({
    picking,
    setPicking,
    order: pickTiles,
    known,
    gone,
    canPick,
    onPick: closePane,
    onTurn: notePlace,
  });
  const acts = useSelectActs({ cellarId, picks, setOnly, putBack });
  const listAdd = useListAdd({
    onAdded: (kind) =>
      picks.untick(
        picks.picked
          .filter((p) => p.type.toLowerCase() === kind.kind)
          .map((p) => p.id),
      ),
  });
  const online = useOnline();
  // The phone's Back ends selecting; at a desk Esc does.
  const stopSelecting = picks.stop;
  useSelectLayer(picks.selecting && !desktop, stopSelecting);
  const { marks, pick: pickTile } = picks;
  const diaryPicks = useMemo(
    () => ({
      markOf: (key: string) =>
        marks === null ? undefined : (marks.get(key) ?? false),
      onPick: pickTile,
      shows: inDiary,
      register: setDiary,
    }),
    [marks, pickTile, inDiary],
  );
  const [arrangeOpen, setArrangeOpen] = useState(false);

  const onPeek = useCallback(
    (key: string) => {
      const found = byKey.get(key);
      if (found !== undefined) setPeek(found.index);
    },
    [byKey],
  );
  const { openPane } = sel;
  const paneOn = useRef(openPane);
  paneOn.current = openPane;
  // One function for good, so a tick draws only its own tile again.
  const onOpen = useCallback((key: string) => paneOn.current(key), []);

  // Jump to a letter: names under A–Z, makers or styles when grouped.
  const [jumpOpen, setJumpOpen] = useState(false);
  const grouped =
    arrangement === "maker" ||
    arrangement === "cellar" ||
    arrangement === "style" ||
    (arrangement === "location" && hasLocations(shown));
  const letters: JumpLetter[] = useMemo(() => {
    if (grouped) {
      const found = new Map<string, JumpLetter>();
      const add = (name: string, count: number, target: string) => {
        const letter = letterOf(name);
        const entry = found.get(letter);
        if (entry === undefined) found.set(letter, { letter, count, target });
        else entry.count += count;
      };
      for (const section of sections) {
        if (arrangement === "maker" && section.key === OTHERS_KEY) {
          // CELLAR-32: makers with one bottle are found by their own letter.
          for (const b of section.bottles)
            add(b.maker ?? "", b.count, tileId(b.key));
        } else {
          add(section.title ?? "", section.count, sectionId(section.key));
        }
      }
      return Array.from(found.values()).sort((a, b) =>
        a.letter < b.letter ? -1 : 1,
      );
    }
    return lettersOf(shown).map((entry) => ({
      letter: entry.letter,
      count: entry.count,
      target: tileId(entry.firstKey),
    }));
  }, [grouped, arrangement, sections, shown]);
  const places =
    arrangement === "cellar"
      ? sections.map((section) => ({
          name: section.title ?? "",
          count: section.count,
          target: sectionId(section.key),
        }))
      : undefined;
  // DESK-41: a column that orders the whole table names the Arrange button.
  // Inside groups it orders each group, and the grouping keeps its name.
  const sortedBy =
    tableOn &&
    !grouped &&
    tableSortGiven !== null &&
    (tableSortGiven.column !== impliedSort?.column ||
      tableSortGiven.direction !== impliedSort.direction)
      ? columnLabel(tableSortGiven.column)
      : undefined;
  // F-126 (FR-10): a shelf you can't edit is a friend's: its tiles show the
  // owner's rating, read-only.
  const visitor = useMemo(
    () => (canEdit ? null : { ownerName: ownerName ?? null }),
    [canEdit, ownerName],
  );
  const openJump = () => {
    if (!grouped && arrangement !== "a-z") setArrangement("a-z");
    setJumpOpen(true);
  };
  const jump = (target: string) => {
    requestAnimationFrame(() =>
      document.getElementById(target)?.scrollIntoView({ block: "start" }),
    );
  };

  const arrangeWord =
    status === "finished"
      ? "Finished"
      : (sortedBy ?? arrangementOf(arrangement).short);
  const keysOn = desktop && order.length > 0;

  const peekItems: QuickLookItem[] = useMemo(
    () =>
      order.map((bottle) => ({
        id: bottle.key,
        title: bottle.name,
        meta:
          [bottle.maker, bottle.style, bottle.cellar?.name]
            .filter(Boolean)
            .join(" · ") || undefined,
        photo: (
          <div className="relative aspect-square w-full overflow-hidden bg-raised">
            <BottlePhoto bottle={bottle} sizes="100vw" />
          </div>
        ),
        extra: (
          <div className="flex items-center gap-2">
            <Stars value={bottle.rating} size="lg" />
            {bottle.rating !== null && (
              <span aria-hidden className="t-section tabular text-ink">
                {formatKitScore(bottle.rating)}
              </span>
            )}
          </div>
        ),
        href: bottle.href,
      })),
    [order],
  );

  const empty = order.length === 0;
  const statusLabel =
    CELLAR_STATUSES.find((entry) => entry.value === status)?.label ?? "";
  // F-158: "· N match" while a search or a filter narrows the shelf, in
  // bottles as the strip counts them (CELLAR-23; "Similar" ones are not
  // matches).
  const noun = cellarNoun(kinds);
  const countShown = filter.open ? openTotal : bottleTotal;
  const matched =
    body !== undefined
      ? null
      : searching
        ? countShown(shown.filter((b) => b.match !== "MEANING"))
        : filtered && countShown(shown) !== bottleTotal(bottles)
          ? countShown(shown)
          : null;
  const summary = cellarEmpty
    ? // V3-24: somebody else's empty cellar still says whose it is.
      canEdit
      ? null
      : (ownerName ?? null)
    : shelfCountLine({
        count: bottleCount,
        // W2-11: a search keeps the cellar's own summary.
        open: searching ? openCount : openTotal(bottles),
        status,
        owner: canEdit ? null : ownerName,
        capped,
        noun,
        match: matched,
      });
  // All bottles says how many cellars: the strip under it has the counts.
  const countLine =
    source.kind === "cellar"
      ? summary
      : cellarEmpty
        ? null
        : allCountLine({
            cellars: source.cellars.length,
            match: searching && body === undefined ? matched : null,
          });
  const compactLine = !all
    ? countLine
    : finishedView
      ? `${formatCount(statusCounts.finished)} finished`
      : shownLine(filter, countShown(shown), noun);
  const access = accessLine({ privacy, place });
  // V3-25: more than two lines beside Edit hold, so Edit goes below the name.
  const manage = !all && canEdit;
  const selectable = canPick && !picks.selecting;
  const longName = manage && title.length > NAME_BESIDE_SELECT;
  const phoneMeta = (
    <>
      {countLine !== null && (
        <span
          className="t-cap tabular text-ink-2"
          data-slot="cellar-list-count"
        >
          {countLine}
        </span>
      )}
      <CellarAccess privacy={privacy} place={place} className="text-ink-2" />
    </>
  );
  // F-158: a search naming one maker leads with the maker's row.
  const makerHit =
    searching && canEdit && arrangement !== "maker" && body === undefined
      ? makerHitOf(bottles, search)
      : null;
  const [editOpen, setEditOpen] = useState(false);
  const [moreOpen, setMoreOpen] = useState(false);
  // The compact bar (Add-bottle cellar-scrolled): once the title row has
  // scrolled away, a one-line bar holds the name and the count.
  const titleRef = useRef<HTMLDivElement | null>(null);
  const [compact, setCompact] = useState(false);
  // biome-ignore lint/correctness/useExhaustiveDependencies: the title leaves and comes back with selecting
  useEffect(() => {
    const title = titleRef.current;
    if (title === null) setCompact(false);
    if (title === null || typeof IntersectionObserver === "undefined") return;
    const observer = new IntersectionObserver(([entry]) =>
      setCompact(entry !== undefined && !entry.isIntersecting),
    );
    observer.observe(title);
    return () => observer.disconnect();
  }, [picks.selecting]);
  // The shelf's one field: the header's on a desk (F-211), the toolbar's on
  // a phone.
  const focusSearch = (options?: FocusOptions) =>
    document
      .querySelector<HTMLElement>(
        desktop
          ? '[data-slot="header-search"] [role="combobox"]'
          : '[data-slot="cellar-list-toolbar"] input[type="search"]',
      )
      ?.focus(options);
  const clearSearch = () => {
    // R-535: a phone's field keeps its own words, so its own Clear, which
    // empties it, takes the focus and drops the search, is what is pressed.
    const own = desktop
      ? null
      : document.querySelector<HTMLElement>(
          '[data-slot="cellar-list-toolbar"] [data-slot="search-clear"]',
        );
    if (own !== null) {
      own.click();
      return;
    }
    feedback("tick");
    // F-262 (FR-24, walk-b N5): the no-match state's Clear search goes with
    // the words, so focus moves first to the shelf's field.
    focusSearch();
    void setSearch(null);
  };
  // CELLAR-26: the compact bar's ways back up.
  const toTop = () => {
    feedback("press");
    document
      .querySelector(SCROLLER_SELECTOR)
      ?.scrollTo({ top: 0, behavior: "smooth" });
  };
  // F-211 (V2-fid-18): on desktop the header field is the shelf's one search
  // ("Search Home Cellar", Cellars-desktop), so the toolbar draws none. Its
  // words reach the shelf as the toolbar's did, 300 ms after the last key.
  const headerTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(
    () => () => {
      if (headerTimer.current !== null) clearTimeout(headerTimer.current);
    },
    [],
  );
  const headerSearch = useMemo(
    () => ({
      ...HEADER_SEARCH,
      placeholder: all ? "Search all bottles" : `Search ${title}`,
      onQuery: (query: string) => {
        if (headerTimer.current !== null) clearTimeout(headerTimer.current);
        headerTimer.current = setTimeout(() => {
          headerTimer.current = null;
          void setSearch(query.trim() === "" ? null : query);
        }, 300);
      },
    }),
    [all, title, setSearch],
  );

  // Select's words, buttons and result: the phone's head and dock, the desk's
  // bar. Finished bottles are counted whole: the diary draws them a page at a
  // time.
  const { selecting, picked } = picks;
  const { act } = acts;
  const narrowed = searching || filtered;
  const finished = useFinishedPicks({
    view: JSON.stringify([status, search, typesParam, openParam, styleParam]),
    diary,
    tiles: pickTiles,
    picks,
    putBack,
    only,
    rest: act?.picks ?? NO_PICKS,
    narrowed,
  });
  const onShow = finishedView ? finished.total : bottlesIn(pickTiles).length;
  const here = finishedView ? finished.here : picks.here;
  const allPicked = finishedView ? onShow > 0 && here >= onShow : picks.all;
  const words =
    acts.slow && act !== null
      ? movingWords(act, acts.own)
      : selectedWords({
          count: picked.length,
          here,
          where: finishedView ? "Finished" : title,
          left: only === null || act === null ? null : act.action,
        });
  const pickAll = () => {
    if (acts.moving || finished.reading) return;
    if (finishedView) finished.pickAll();
    // ⌘A on Highlights: the shelves become the whole list, all of it ticked.
    else if (shelves !== null)
      picks.pickAll(
        shownSections.flatMap((section) =>
          section.bottles.flatMap((b) => pickTileOf(b, cellarId).bottles),
        ),
      );
    else picks.pickAll();
  };
  const stop = () => {
    feedback("tick");
    picks.stop();
  };
  // What a search or a filter hides keeps its ticks, unless it is all there is.
  const clearPicks = () => {
    setOnly(null);
    if (here === 0 || here === picked.length) {
      picks.drop();
      return;
    }
    // The diary draws a page at a time: its ticks go by what they are on.
    const finishedOnes = narrowed
      ? finished.ids
      : new Set(picked.filter((p) => p.finished).map((p) => p.id));
    picks.drop(
      (finishedView ? finishedOnes : null) ??
        new Set(bottlesIn(pickTiles).map((b) => b.id)),
    );
  };
  const seeStayed = (batchId: string) => {
    feedback("press");
    if (all && status === "all") void setStayedParam(batchId);
    else navigate.push(stayedHref(batchId));
  };
  // The act under way, or what failed of it while some of its rest is ticked.
  const working =
    acts.slow ||
    (acts.own !== null &&
      only !== null &&
      picked.length > 0 &&
      batchState(acts.own) === "failed" &&
      canResumeBatch(acts.own));
  useSecondTap(
    !selecting
      ? "none"
      : working
        ? "working"
        : picked.length === 0
          ? "all"
          : "actions",
  );
  const allButton = (className?: string) => (
    <AllButton
      all={allPicked}
      total={onShow}
      count={picked.length}
      disabled={acts.moving || listAdd.busy}
      busy={finished.reading}
      onAll={pickAll}
      onClear={clearPicks}
      className={className}
    />
  );
  const actions = (
    <SelectActions
      picked={picked}
      finishedView={finishedView}
      disabled={!online || acts.moving || acts.sorting || listAdd.busy}
      tooMany={picked.length > MOST_BOTTLES}
      phone={!desktop}
      shelf={bottles}
      onRun={(action, chosen, to) => {
        listAdd.dismiss();
        acts.run(action, chosen, to);
      }}
      onAdd={(list, kind) => {
        if (acts.own !== null) acts.last.dismiss();
        listAdd.add(list, kind);
      }}
    />
  );
  const result = (
    <SelectResult
      acts={acts}
      list={listAdd.line}
      listBusy={listAdd.busy}
      onListDismiss={listAdd.dismiss}
      selecting={selecting}
      cellarId={cellarId}
      onSee={seeStayed}
    />
  );
  const ownLine = hasOwnLine(acts, listAdd.line);
  const docked = selecting || ownLine;
  const selectButton = (
    <Button
      ref={picks.selectRef}
      variant="outline"
      data-slot="cellar-select"
      onClick={() => {
        feedback("press");
        picks.start();
      }}
    >
      Select
    </Button>
  );
  const peeked = peek === null ? undefined : order[peek];
  const peekedOn =
    peeked !== undefined && (marks?.get(peeked.key) ?? false) === true;

  return (
    <HeldBeforeProvider value={heldBefore}>
      <ListOverlayContext.Provider value={overlayWrites}>
        <ShelfHrefContext.Provider value={linkOf}>
          <ShelfVisitorContext.Provider value={visitor}>
            <div
              ref={root}
              className="group/shelf md:flex md:items-start"
              data-slot="cellar-list"
              // What sticks over the rows, so what a row scrolled into view
              // must clear (their scroll-mt): the compact bar on a phone, the
              // bulk bar while ticking, nothing at a desk otherwise. More than
              // that took the list to its top as a pane opened (H-81).
              data-picking={selecting ? "" : undefined}
            >
              {/* V3-21: from `md` 32 at each side, as the header's search. */}
              <div
                className={cn(
                  "flex min-w-0 flex-1 flex-col gap-4 md:px-4",
                  // The dock stands at the foot of the screen, however short
                  // the list is. The scroller pads 16 at each end.
                  docked &&
                    (selecting
                      ? "max-md:min-h-[calc(100dvh-2rem-env(safe-area-inset-top))]"
                      : "max-md:min-h-[calc(100dvh-2rem-var(--ca-tabbar-h)-env(safe-area-inset-top)-env(safe-area-inset-bottom))]"),
                )}
              >
                {/* Cellars-desktop `shelf` (DSA-72): back, name and count in
                  the shell's header, Edit outlined beside its search. */}
                {desktop && (
                  <ListDeskHeader
                    back={all}
                    title={title}
                    meta={
                      [countLine, access].filter(Boolean).join(" · ") ||
                      undefined
                    }
                    search={headerSearch}
                    actions={
                      source.kind === "cellar" && canEdit ? (
                        <>
                          {/* F-71: the board's outlined Share, beside Edit. */}
                          <Button
                            variant="outline"
                            data-slot="cellar-share"
                            onClick={() =>
                              void shareCellar(source.id, source.name)
                            }
                          >
                            <ShareOut aria-hidden />
                            Share
                          </Button>
                          <Button
                            variant="outline"
                            data-slot="cellar-edit"
                            onClick={() => {
                              feedback("press");
                              setEditOpen(true);
                            }}
                          >
                            <Edit aria-hidden />
                            Edit
                          </Button>
                        </>
                      ) : undefined
                    }
                  />
                )}
                {!desktop && (
                  <CompactBar
                    show={compact && !selecting}
                    cellarName={title}
                    countLine={compactLine}
                    arrange={
                      all && !cellarEmpty ? (
                        <Button
                          variant="outline"
                          aria-haspopup="dialog"
                          aria-label={`Arrange: ${arrangeWord}`}
                          className="shrink-0 px-3"
                          onClick={() => setArrangeOpen(true)}
                        >
                          <Arrange aria-hidden />
                          {arrangeWord}
                        </Button>
                      ) : undefined
                    }
                    onTop={toTop}
                    onSearch={
                      cellarEmpty
                        ? undefined
                        : () => {
                            // In the tap, or an iPhone opens no keyboard.
                            focusSearch({ preventScroll: true });
                            toTop();
                          }
                    }
                  />
                )}
                {selecting && !desktop && (
                  <SelectHead words={words} onStop={acts.slow ? null : stop}>
                    {!acts.slow &&
                      (picked.length > 0 || allPicked) &&
                      allButton("shrink-0")}
                  </SelectHead>
                )}
                {desktop && docked && (
                  // V1-23: in reach down a long list. The scroller pads 16, and
                  // sticky counts from inside it.
                  <div className="sticky -top-4 z-20 -mx-4 -mb-4 flex flex-col gap-2 bg-background px-4 py-3">
                    {selecting && (
                      <SelectBar
                        words={words}
                        onStop={acts.slow ? null : stop}
                        end={acts.slow ? undefined : allButton()}
                      >
                        {working ? (
                          <div className="min-w-60 flex-1">
                            <SelectWorking acts={acts} />
                          </div>
                        ) : (
                          actions
                        )}
                      </SelectBar>
                    )}
                    {ownLine && (
                      <div className="overflow-hidden rounded-md [&>section]:border-t-0">
                        {result}
                      </div>
                    )}
                  </div>
                )}
                <div
                  data-slot="cellar-list-page"
                  // Nothing else can be tapped while the bottles move.
                  inert={selecting && acts.moving}
                  className={cn(
                    "flex min-w-0 flex-col gap-4 transition-opacity duration-(--ca-dur-short) ease-standard",
                    selecting && acts.slow && "opacity-38",
                  )}
                >
                  <header
                    data-slot="cellar-list-top"
                    className={cn(
                      "-mx-4 flex flex-col gap-3 bg-background px-4 pt-3 pb-1 md:pt-1",
                      selecting && "max-md:pt-0",
                    )}
                  >
                    {!selecting && (
                      <ListTitle
                        titleRef={titleRef}
                        back={all}
                        title={title}
                        long={longName}
                        meta={phoneMeta}
                        action={
                          desktop ? undefined : (
                            <>
                              {selectable && selectButton}
                              {manage && cellarEmpty && (
                                <button
                                  type="button"
                                  onClick={() => {
                                    feedback("press");
                                    setEditOpen(true);
                                  }}
                                  // FR-1 / W2-6: a worded control keeps a 3:1 outline.
                                  data-slot="cellar-edit"
                                  className="t-head flex h-11 min-w-11 shrink-0 items-center justify-center rounded-md border border-edge-2 px-2.5 text-act-ink outline-none focus-visible:outline-2 focus-visible:outline-solid focus-visible:outline-act-ink"
                                >
                                  Edit
                                </button>
                              )}
                              {manage && (
                                <AnchoredSheet
                                  open={moreOpen}
                                  onOpenChange={setMoreOpen}
                                  title={title}
                                  align="end"
                                  trigger={
                                    <IconButton
                                      variant="outline"
                                      aria-label={`More for ${title}`}
                                      data-slot="cellar-more"
                                      className="shrink-0 rounded-md"
                                    >
                                      <More aria-hidden />
                                    </IconButton>
                                  }
                                >
                                  <div className="pb-2">
                                    {/* An empty cellar has its Edit beside
                                      this (FR-1). */}
                                    {!cellarEmpty && (
                                      <button
                                        type="button"
                                        data-slot="cellar-more-edit"
                                        onClick={() => {
                                          feedback("press");
                                          openAfterClose(
                                            () => setMoreOpen(false),
                                            () => setEditOpen(true),
                                          );
                                        }}
                                        className="t-body flex min-h-12 w-full items-center gap-3 rounded-md px-2 text-left text-ink outline-none focus-visible:outline-2 focus-visible:outline-solid focus-visible:outline-act-ink active:bg-raised"
                                      >
                                        <Edit aria-hidden className="size-5" />
                                        Edit cellar
                                      </button>
                                    )}
                                    <button
                                      type="button"
                                      data-slot="cellar-more-import"
                                      onClick={() => {
                                        feedback("press");
                                        openAfterClose(
                                          () => setMoreOpen(false),
                                          () =>
                                            navigate.push(
                                              importHref(
                                                "import",
                                                cellarId,
                                                "cellar",
                                              ),
                                            ),
                                        );
                                      }}
                                      className="t-body flex min-h-12 w-full items-center gap-3 rounded-md px-2 text-left text-ink outline-none focus-visible:outline-2 focus-visible:outline-solid focus-visible:outline-act-ink active:bg-raised"
                                    >
                                      <Document
                                        aria-hidden
                                        className="size-5"
                                      />
                                      Import a spreadsheet
                                    </button>
                                  </div>
                                </AnchoredSheet>
                              )}
                            </>
                          )
                        }
                      />
                    )}
                    {stayedParam !== null && all && (
                      <div
                        data-slot="cellar-stayed"
                        className="flex min-h-11 items-center gap-3 rounded-md bg-card py-1.5 pr-2 pl-4"
                      >
                        <p
                          role="status"
                          className="t-body m-0 min-w-0 flex-1 text-ink"
                        >
                          {stayed.failed
                            ? "Couldn’t find the ones that stayed"
                            : stayed.ids === null
                              ? "Finding the ones that stayed…"
                              : `${formatCount(stayed.ids.size)} stayed, poured or moved since`}
                        </p>
                        <Button
                          variant="outline"
                          onClick={() => {
                            feedback("tick");
                            void setStayedParam(null);
                          }}
                        >
                          Show all
                        </Button>
                      </div>
                    )}
                    {!cellarEmpty && narrow === null && (
                      <ListToolbar
                        desktop={desktop}
                        search={search}
                        searchLabel={
                          all ? "Search all bottles" : "Search this cellar"
                        }
                        pending={pending}
                        onSearch={(next) => void setSearch(next)}
                        select={desktop && selectable && selectButton}
                        arrange={
                          <ArrangeSheet
                            arrangement={arrangement}
                            onArrangementChange={(next) =>
                              setArrangement(next, true)
                            }
                            status={status}
                            onStatusChange={(next) =>
                              void setStatus(next === "in-cellar" ? null : next)
                            }
                            statusCounts={statusCounts}
                            onJump={openJump}
                            without={without}
                            jumpLabel={
                              arrangement === "cellar"
                                ? "Jump to a cellar"
                                : undefined
                            }
                            sortedBy={sortedBy}
                            // F-156/F-157 (W2-10, Q-21): a search keeps the
                            // shelf's sort and its name; it never flips to Match.
                            searching={false}
                            open={arrangeOpen}
                            onOpenChange={setArrangeOpen}
                          />
                        }
                        view={view}
                        onView={finishedView ? undefined : setView}
                        statusLabel={
                          status === "in-cellar" ? null : statusLabel
                        }
                        whereWords={
                          all
                            ? "what is in your cellars"
                            : "what is in the cellar"
                        }
                        onStatusClear={() => void setStatus(null)}
                        filters={
                          // Cellars-Shelves `no-match`: a search that finds nothing here
                          // draws no strip. All bottles' board keeps it.
                          body === undefined &&
                          (all || !(searching && empty)) && (
                            <ListFilters
                              bottles={bottles}
                              keep={all}
                              counts={counts}
                              wineStyles={wineStyles}
                              filter={filter}
                              noun={noun}
                              onFilter={setFilter}
                            />
                          )
                        }
                      />
                    )}
                  </header>

                  {!selecting && canEdit && listAdd.line === null && (
                    <EarlierBatch
                      acts={acts}
                      cellarId={cellarId}
                      onSee={seeStayed}
                    />
                  )}

                  {/* FI2-23 (Add-bottle `fin.has`: not while filtering): the
                  row is the shelf's, not a search's or the diary's. */}
                  {!searching &&
                    !selecting &&
                    !finishedView &&
                    !filtered &&
                    cellarId !== null &&
                    needsDetails > 0 && (
                      <ToFinishRow
                        count={needsDetails}
                        href={`/to-finish?cellar=${cellarId}`}
                      />
                    )}

                  {makerHit !== null && !selecting && (
                    <Link
                      href={makerHit.href}
                      data-slot="cellar-search-maker"
                      className="flex min-h-14 items-center gap-3 rounded-md border border-edge bg-card px-3 py-2 text-ink outline-none focus-visible:outline-2 focus-visible:outline-solid focus-visible:outline-act-ink"
                    >
                      <Factory
                        aria-hidden
                        className="size-5 shrink-0 text-ink-2"
                      />
                      <span className="flex min-w-0 flex-1 flex-col">
                        <span className="t-head line-clamp-1">
                          {makerHit.name}
                        </span>
                        <span className="t-cap tabular text-ink-2">
                          {makerHit.line}
                        </span>
                      </span>
                      <ChevronRight
                        aria-hidden
                        className="size-4 shrink-0 text-ink-3"
                      />
                    </Link>
                  )}

                  {body !== undefined ? (
                    <DiaryPicksContext.Provider
                      value={canPick ? diaryPicks : null}
                    >
                      {body}
                    </DiaryPicksContext.Provider>
                  ) : empty ? (
                    <ListNothing
                      cellar={source.kind === "cellar" ? source : null}
                      canEdit={canEdit}
                      search={search}
                      kinds={kinds}
                      filter={filter}
                      filtered={filtered}
                      finished={statusCounts.finished}
                      elsewhere={elsewhere}
                      onClearSearch={clearSearch}
                      onClearFilter={() => setFilter(NO_FILTER)}
                      onShowFinished={() => {
                        feedback("tick");
                        void setStatus("finished");
                      }}
                    />
                  ) : (
                    <ListShown
                      desktop={desktop}
                      view={view}
                      table={
                        tableOn
                          ? { sort: tableSort, onSort: setTableSort }
                          : null
                      }
                      sections={shownSections}
                      shelves={shelves}
                      addedToday={addedToday}
                      onSeeAll={(shelf) => {
                        feedback("tick");
                        setArrangement(shelf.seeAll.arrangement);
                        setFilter(shelf.seeAll.filter);
                      }}
                      onSeeNewest={() => {
                        feedback("tick");
                        setArrangement("newest");
                      }}
                      onPeek={onPeek}
                      onOpen={onOpen}
                      selectedKey={selected}
                      picked={marks}
                      onPick={canPick ? picks.pick : undefined}
                      onPickAll={
                        canPick
                          ? (on) => (on ? pickAll() : clearPicks())
                          : undefined
                      }
                      // A cellar's head is its door alone; Arrange has the jump.
                      onJump={arrangement === "cellar" ? undefined : openJump}
                      canEdit={canEdit}
                      overlay={overlay}
                    />
                  )}

                  {!(empty && searching) && !selecting && elsewhere}
                </div>
                {!desktop && docked && (
                  <SelectDock
                    result={ownLine ? result : null}
                    bar={
                      !selecting ? null : working ? (
                        <SelectWorking acts={acts} />
                      ) : picked.length === 0 ? (
                        allButton("flex-1")
                      ) : (
                        actions
                      )
                    }
                  />
                )}
              </div>

              {/* Around the pane, which goes with a bottle that leaves the list
                (R-446). */}
              <RatePourProvider>
                {desktop && paneBottle !== undefined && (
                  <div
                    // VK-4: a picked row with no pane open leaves this empty, and
                    // its negative margin then widened the shelf past the gutter.
                    className="sticky -top-4 -my-4 -mr-4 h-[calc(100dvh-4.75rem)] shrink-0 empty:hidden"
                  >
                    <BottlePane
                      bottle={paneBottle}
                      cellarId={paneBottle.cellar?.id ?? cellarId ?? undefined}
                      open={sel.paneOpen}
                      onClose={sel.closePane}
                      onPrevious={
                        (byKey.get(paneBottle.key)?.index ?? 0) > 0
                          ? sel.previous
                          : undefined
                      }
                      onNext={
                        (byKey.get(paneBottle.key)?.index ?? order.length) <
                        order.length - 1
                          ? sel.next
                          : undefined
                      }
                      onExpand={() => navigate.push(linkOf(paneBottle.href))}
                      pageHref={linkOf(paneBottle.href)}
                    />
                  </div>
                )}
              </RatePourProvider>

              {keysOn && (
                <ShelfKeys
                  paneOpen={sel.paneOpen}
                  onNext={sel.next}
                  onPrevious={sel.previous}
                  onRow={tableOn ? undefined : sel.stepRow}
                  onSpace={() => {
                    if (selected === null) return false;
                    if (sel.paneOpen) sel.closePane();
                    else sel.openPane(selected);
                  }}
                  onNewTab={() => {
                    if (paneBottle === undefined) return false;
                    window.open(linkOf(paneBottle.href), "_blank", "noopener");
                  }}
                  onPick={
                    canPick
                      ? () => {
                          if (selected === null) return false;
                          picks.pick(selected, false);
                        }
                      : undefined
                  }
                  onPickAll={canPick ? pickAll : undefined}
                  onToggleView={() => {
                    feedback("tick");
                    setView(view === "tiles" ? "rows" : "tiles");
                  }}
                  onArrange={() => setArrangeOpen(true)}
                  onEdit={manage ? () => setEditOpen(true) : undefined}
                  onFavourite={() => {
                    if (paneBottle === undefined || !canEdit) return false;
                    keyWrites.favourite(paneBottle);
                  }}
                  group={
                    all
                      ? ALL_SHELF_KEYS
                      : canEdit
                        ? SHELF_KEYS
                        : FRIEND_SHELF_KEYS
                  }
                />
              )}
              {selecting && desktop && !acts.moving && (
                <PickEscape onEscape={picks.stop} />
              )}

              <QuickLook
                open={peek !== null}
                onOpenChange={(open) => {
                  if (!open) setPeek(null);
                }}
                items={peekItems}
                index={peek ?? 0}
                // It counted tiles, and every number here is bottles.
                counter={false}
                action={
                  canPick && peeked !== undefined ? (
                    <Button
                      variant="outline"
                      data-slot="cellar-peek-select"
                      onClick={() => {
                        feedback("toggle");
                        picks.pick(peeked.key, false);
                        setPeek(null);
                      }}
                    >
                      <SquareCheck aria-hidden />
                      {peekedOn ? "Unselect" : "Select"}
                    </Button>
                  ) : undefined
                }
                onIndexChange={setPeek}
              />
              {cellarId !== null && canEdit && (
                <EditCellarSheet
                  open={editOpen}
                  onOpenChange={setEditOpen}
                  cellarId={cellarId}
                />
              )}
              <JumpSheet
                open={jumpOpen}
                onOpenChange={setJumpOpen}
                title={
                  arrangement === "maker"
                    ? "Jump to a maker"
                    : arrangement === "cellar"
                      ? "Jump to a cellar"
                      : "Jump to a letter"
                }
                places={places}
                letters={letters}
                onJump={jump}
              />
            </div>
          </ShelfVisitorContext.Provider>
        </ShelfHrefContext.Provider>
      </ListOverlayContext.Provider>
    </HeldBeforeProvider>
  );
}
