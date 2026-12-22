"use client";

import { Factory, LayoutGrid } from "lucide-react";
import Image from "next/image";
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
import { AppBar } from "@/components/app/AppBar";
import { IconButton } from "@/components/app/IconButton";
import {
  ChevronLeft,
  ChevronRight,
  Close,
  Edit,
  ListView,
  Search,
  ShareOut,
} from "@/components/app/icons";
import { Link } from "@/components/app/Link";
import { notify } from "@/components/app/notify";
import {
  isTyping,
  type KeyGroup,
  useAppKey,
  usePageKeys,
} from "@/components/app/overlays/app-keys";
import { DesktopPane } from "@/components/app/overlays/DesktopPane";
import { openLayers } from "@/components/app/overlays/layers";
import { useListSelection } from "@/components/app/overlays/list-selection";
import {
  QuickLook,
  type QuickLookItem,
} from "@/components/app/overlays/QuickLook";
import { CountFilters } from "@/components/app/parts/CountStrip";
import { usePhoto } from "@/components/app/parts/Photo";
import { Stars } from "@/components/app/parts/Stars";
import { SegmentedControl } from "@/components/app/SegmentedControl";
import { SCROLLER_SELECTOR } from "@/components/app/TabBar";
import { useNavigate } from "@/components/app/useNavigate";
import { LANDED_PARAM, parseLanded } from "@/components/capture/batch/landing";
import type { ApiItemType } from "@/components/cellar-api/itemTypes";
import { ToFinishRow } from "@/components/drafts/ToFinishRow";
import {
  ItemPane,
  ItemPaneMenu,
  useItemPaneSource,
} from "@/components/item/ItemPane";
import type { HeaderSearchConfig } from "@/components/search/HeaderSearch";
import { DesktopHeaderContent } from "@/components/shell/DesktopHeader";
import { SearchField } from "@/components/shell/SearchField";
import { Button } from "@/components/ui/button";
import { breakpointUp, useMediaQuery } from "@/hooks/useMediaQuery";
import { now as clockNow } from "@/lib/clock";
import { feedback } from "@/lib/feedback";
import { type ShareCapabilities, shareLink } from "@/lib/share/share-link";
import { cn } from "@/lib/utils";
import { getNextPlaceholder } from "@/utilities";
import { EditCellarSheet } from "../CellarForm";
import { CELLAR_STATUSES, type CellarStatus } from "../cellarItemsQuery";
import { ArrangeSheet } from "./ArrangeSheet";
import {
  accessLine,
  CellarAccess,
  type CellarAccessProps,
} from "./CellarAccess";
import { EmptyShelf } from "./EmptyShelf";
import { CELLARS_SECTION_HEAD } from "./index-card";
import { type JumpLetter, JumpSheet } from "./JumpSheet";
import {
  ListBody,
  NoMatch,
  sectionId,
  type ListView as View,
} from "./ListBody";
import {
  BottlePlate,
  ListRow,
  ListTile,
  ShelfHrefContext,
  ShelfVisitorContext,
  tileId,
} from "./ListTile";
import {
  type Arrangement,
  addedTodayOf,
  arrange,
  bottleTotal,
  cellarNoun,
  countedTotal,
  DEFAULT_ARRANGEMENT,
  filterBottles,
  hasDrinkBy,
  hasLocations,
  hasSharedStyle,
  isFiltered,
  type ListBottle,
  type ListFilter,
  type ListSection,
  letterOf,
  lettersOf,
  makerHitOf,
  NO_FILTER,
  noMatchTitle,
  OTHERS_KEY,
  openTotal,
  parseArrangement,
  parseListFilter,
  positionLabel,
  shelfCountLine,
  shelfItemHref,
  shelvesOf,
  stripCounts,
  wineStyleCounts,
  withOwnerNotes,
} from "./model";
import { ListOverlayContext, useBottleKeyWrites, useListOverlay } from "./rate";
import { SelectBar } from "./SelectBar";
import {
  columnLabel,
  ShelfTable,
  sortSections,
  type TableSort,
  tableSortOf,
  useTableRatingClear,
} from "./ShelfTable";
import { Shelves } from "./Shelves";

export type CellarListProps = {
  cellarId: string;
  cellarName: string;
  /** Every tile the server read (the cellar, or a search in it). */
  bottles: readonly ListBottle[];
  /** The header's count: bottles in the cellar (In cellar). */
  bottleCount: number;
  capped: boolean;
  search: string;
  status: CellarStatus;
  statusCounts: Record<CellarStatus, number>;
  needsDetails: number;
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

/** CELLAR-27: the view last chosen on this device, for every cellar. */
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

/** The longest name two lines hold beside a phone's Edit, in letters. */
const NAME_BESIDE_EDIT = 30;

/** V3-13: the arrangement last chosen in the sheet, kept as the view is. */
const SORT_KEY = "ca.cellar.sort";
const readSort = (): Arrangement | null => {
  try {
    const kept = window.localStorage.getItem(SORT_KEY);
    return kept === null ? null : parseArrangement(kept);
  } catch {
    return null;
  }
};
const keepSort = (sort: Arrangement) => {
  try {
    window.localStorage.setItem(SORT_KEY, sort);
  } catch {
    // No storage: the address still holds it.
  }
};

/** From `md` the second view is the table (Cellars-desktop `table`). */
const DESK_VIEWS = [VIEWS[0], { ...VIEWS[1], label: "Table" }] as const;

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

/**
 * The shelf's own rows in the keys dialog (Cellars-desktop `keys`), beside
 * MC-sel's J K / Enter / O / Esc. A friend's shelf has no Select or Edit.
 */
const SHELF_KEYS: KeyGroup = {
  title: "On this page",
  rows: [
    { keys: "← →", does: "Previous, next" },
    { keys: "↑ ↓", does: "A row up or down" },
    { keys: "Enter", does: "Open the page" },
    { keys: "Space", does: "Peek in the pane" },
    { keys: "⌘ Enter", does: "In a new tab" },
    { keys: "X", does: "Select" },
    { keys: "⌘ A", does: "Select all" },
    { keys: "T", does: "Tiles or table" },
    { keys: "S", does: "Arrange" },
    { keys: "E", does: "Edit the cellar" },
    { keys: "H", does: "Favorite" },
  ],
};
const FRIEND_SHELF_KEYS: KeyGroup = {
  title: "On this page",
  rows: [
    { keys: "← →", does: "Previous, next" },
    { keys: "↑ ↓", does: "A row up or down" },
    { keys: "Enter", does: "Open the page" },
    { keys: "Space", does: "Peek in the pane" },
    { keys: "⌘ Enter", does: "In a new tab" },
    { keys: "T", does: "Tiles or table" },
    { keys: "S", does: "Arrange" },
  ],
};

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
 * A bottle's photo in the pane's head and the quick look: all of it, never
 * cropped (V1-25), or its plate when there is none or it does not load.
 */
export function BottlePhoto({
  bottle,
  sizes,
}: {
  bottle: ListBottle;
  sizes: string;
}) {
  const photo = usePhoto(bottle.photoUrl);
  if (photo.url === null) return <BottlePlate bottle={bottle} />;
  return (
    <Image
      src={photo.url}
      alt=""
      fill
      sizes={sizes}
      placeholder={getNextPlaceholder(bottle.photoPlaceholder)}
      className="object-contain"
      onError={photo.onError}
    />
  );
}

/**
 * The desktop pane for one bottle (MC-panes). It reads the item itself and
 * hands the read to both the pane's body and its glass `⋯` (H-115).
 */
export function BottlePane({
  bottle,
  cellarId,
  open,
  onClose,
  onPrevious,
  onNext,
  onExpand,
  position,
  pageHref,
}: {
  bottle: ListBottle;
  cellarId: string;
  open: boolean;
  onClose: () => void;
  onPrevious?: () => void;
  onNext?: () => void;
  onExpand: () => void;
  /** F-256: "n of m" in the head, the bottle's place on the shelf. */
  position?: string;
  /** F-256: the bottle's page, for the body's "Open the page" row. */
  pageHref?: string;
}) {
  const source = useItemPaneSource(bottle.itemId, bottle.type);
  return (
    <DesktopPane
      open={open}
      onClose={onClose}
      title={bottle.name}
      photo={<BottlePhoto bottle={bottle} sizes="440px" />}
      onPrevious={onPrevious}
      onNext={onNext}
      onExpand={onExpand}
      // F-274: Open page with its words, as the map and list panes say it.
      expandLabel="Open page"
      position={position}
      // H5-151: the menu's add opens on the cellar the pane opened from.
      more={<ItemPaneMenu source={source} cellarId={cellarId} />}
    >
      <ItemPane
        itemId={bottle.itemId}
        itemType={bottle.type}
        cellarId={cellarId}
        source={source}
        pageHref={pageHref}
      />
    </DesktopPane>
  );
}

/**
 * The cellar list (C1; combined/Cellar-flow, areas/Cellars-Shelves,
 * desktop/Cellar): a sticky top (back, name, bottles, Edit, tiles or rows;
 * the search and Arrange; the Open and kind counts), the Needs-details
 * count, then the bottles as the Arrange sheet says. Hold a tile to peek
 * (quick look); from `md` a click opens the 440 pane beside the grid and the
 * keys move a selection.
 */
export function CellarList({
  cellarId,
  cellarName,
  bottles: given,
  bottleCount,
  capped,
  search,
  status,
  statusCounts,
  needsDetails,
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
      ...(canEdit && hasLocations(bottles) ? [] : (["location"] as const)),
      ...(canEdit && hasDrinkBy(bottles) ? [] : (["drink-by"] as const)),
      ...(hasSharedStyle(bottles) ? [] : (["style"] as const)),
    ],
    [canEdit, bottles],
  );
  // V3-13: the address, else the arrangement kept on this device, where this
  // shelf offers it. A batch that just landed is shown on the plain shelf.
  const [keptSort, setKeptSort] = useState<Arrangement | null>(null);
  useLayoutEffect(() => setKeptSort(readSort()), []);
  const fallback: Arrangement =
    keptSort === null || landed.length > 0 || without.includes(keptSort)
      ? DEFAULT_ARRANGEMENT
      : keptSort;
  const arrangement =
    sortParam === null ? fallback : parseArrangement(sortParam);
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
    (href: string) => shelfItemHref(href, cellarId, arrangement),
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
      keepSort(next);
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

  const shown = useMemo(
    () => filterBottles(bottles, filter),
    [bottles, filter],
  );
  const counts = useMemo(
    () => stripCounts(bottles, filter.open),
    [bottles, filter.open],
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
  }, [now, searching, filtered, arrangement, bottles, landed]);
  const sections = useMemo(
    () =>
      splitByMatch(
        arrange(shown, arrangement === "shelves" ? "a-z" : arrangement),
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
    [shown, arrangement, addedToday.length, filter.open],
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
      arrangement === "shelves" && !searching && !tableOn
        ? shelvesOf(shown, filter.open)
        : null,
    [shown, filter.open, arrangement, searching, tableOn],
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

  // DSA-81: Select. Ticked tiles, null while not selecting; Shift ticks a run.
  const canPick = desktop && canEdit && !cellarEmpty;
  const [picking, setPicking] = useState<ReadonlySet<string> | null>(null);
  const pickAnchor = useRef<string | null>(null);
  const pick = (key: string, range: boolean) => {
    if (!canPick) return;
    const keys = order.map((b) => b.key);
    const anchor = pickAnchor.current;
    setPicking((current) => {
      const next = new Set(current ?? []);
      const from = anchor === null ? -1 : keys.indexOf(anchor);
      const to = keys.indexOf(key);
      if (range && from !== -1 && to !== -1) {
        for (const k of keys.slice(Math.min(from, to), Math.max(from, to) + 1))
          next.add(k);
        return next;
      }
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
    pickAnchor.current = key;
    sel.closePane();
  };
  const pickAll = () => {
    if (!canPick) return;
    sel.closePane();
    setPicking(new Set(order.map((b) => b.key)));
  };
  const clearPicks = () => {
    setPicking(null);
    pickAnchor.current = null;
  };
  // F-262 (FR-24): leaving select mode unmounts the bar. If focus was in it
  // (Esc, Clear, a bulk write), it lands on Select, the toolbar's button
  // that put the bar there, never on <body>. In the commit, not a frame.
  const selectRef = useRef<HTMLButtonElement | null>(null);
  const wasPicking = useRef(false);
  useLayoutEffect(() => {
    const left = wasPicking.current && picking === null;
    wasPicking.current = picking !== null;
    if (!left) return;
    const active = document.activeElement;
    if (active === null || active === document.body) {
      selectRef.current?.focus();
    }
  }, [picking]);
  const pickedTiles = useMemo(
    () => (picking === null ? [] : order.filter((b) => picking.has(b.key))),
    [picking, order],
  );
  // The table's Rating cell reads the row's own review before it writes.
  const [rateTarget, setRateTarget] = useState<ListBottle | undefined>();
  const tableWrites = useBottleKeyWrites(rateTarget, overlay);
  const clearRating = useTableRatingClear(rateTarget, overlay);
  const [arrangeOpen, setArrangeOpen] = useState(false);

  const onPeek = useCallback(
    (key: string) => {
      const found = byKey.get(key);
      if (found !== undefined) setPeek(found.index);
    },
    [byKey],
  );
  const onOpen = (key: string) => sel.openPane(key);

  // Jump to a letter: names under A–Z, makers or styles when grouped.
  const [jumpOpen, setJumpOpen] = useState(false);
  const grouped =
    arrangement === "maker" ||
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

  const keysOn = desktop && order.length > 0;

  const peekItems: QuickLookItem[] = useMemo(
    () =>
      order.map((bottle) => ({
        id: bottle.key,
        title: bottle.name,
        meta:
          [bottle.maker, bottle.style].filter(Boolean).join(" · ") || undefined,
        photo: (
          <div className="relative aspect-square w-full overflow-hidden bg-raised">
            <BottlePhoto bottle={bottle} sizes="100vw" />
          </div>
        ),
        extra: <Stars value={bottle.rating} size="lg" />,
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
  const countShown = filter.open ? openTotal : bottleTotal;
  const matched =
    body !== undefined
      ? null
      : searching
        ? countShown(shown.filter((b) => b.match !== "MEANING"))
        : filtered && countShown(shown) !== bottleTotal(bottles)
          ? countShown(shown)
          : null;
  const countLine = cellarEmpty
    ? // V3-24: somebody else's empty cellar still says whose it is.
      canEdit
      ? null
      : (ownerName ?? null)
    : shelfCountLine({
        count: bottleCount,
        // W2-11: a search keeps the cellar's own summary.
        open: searching ? openCount : counts.open.count,
        status,
        owner: canEdit ? null : ownerName,
        capped,
        noun: cellarNoun(kinds),
        match: matched,
      });
  const access = accessLine({ privacy, place });
  // V3-25: more than two lines beside Edit hold, so Edit goes below the name.
  const longName = canEdit && cellarName.length > NAME_BESIDE_EDIT;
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
  const finishedView = status === "finished";
  const [editOpen, setEditOpen] = useState(false);
  // The compact bar (Add-bottle cellar-scrolled): once the title row has
  // scrolled away, a one-line bar holds the name and the count.
  const titleRef = useRef<HTMLDivElement | null>(null);
  const [compact, setCompact] = useState(false);
  useEffect(() => {
    const title = titleRef.current;
    if (title === null || typeof IntersectionObserver === "undefined") return;
    const observer = new IntersectionObserver(([entry]) =>
      setCompact(entry !== undefined && !entry.isIntersecting),
    );
    observer.observe(title);
    return () => observer.disconnect();
  }, []);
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
      placeholder: `Search ${cellarName}`,
      onQuery: (query: string) => {
        if (headerTimer.current !== null) clearTimeout(headerTimer.current);
        headerTimer.current = setTimeout(() => {
          headerTimer.current = null;
          void setSearch(query.trim() === "" ? null : query);
        }, 300);
      },
    }),
    [cellarName, setSearch],
  );

  return (
    <ListOverlayContext.Provider value={overlayWrites}>
      <ShelfHrefContext.Provider value={linkOf}>
        <ShelfVisitorContext.Provider value={visitor}>
          <div
            className="group/shelf md:flex md:items-start"
            data-slot="cellar-list"
            // What sticks over the rows, so what a row scrolled into view
            // must clear (their scroll-mt): the compact bar on a phone, the
            // bulk bar while ticking, nothing at a desk otherwise. More than
            // that took the list to its top as a pane opened (H-81).
            data-picking={picking === null ? undefined : ""}
          >
            {/* V3-21: from `md` 32 at each side, as the header's search. */}
            <div className="flex min-w-0 flex-1 flex-col gap-4 md:px-4">
              {/* Cellars-desktop `shelf` (DSA-72): back, name and count in
                  the shell's header, Edit outlined beside its search. */}
              {desktop && (
                <DesktopHeaderContent
                  back={
                    <Link
                      href="/cellars"
                      aria-label="Cellars"
                      className="-ml-2 flex size-11 shrink-0 items-center justify-center rounded-md text-ink outline-none focus-visible:outline-2 focus-visible:outline-solid focus-visible:outline-act-ink"
                    >
                      <ChevronLeft aria-hidden className="size-6" />
                    </Link>
                  }
                  // CELLAR-38: one line here, so the pointer reads the rest.
                  title={<span title={cellarName}>{cellarName}</span>}
                  meta={
                    [countLine, access].filter(Boolean).join(" · ") || undefined
                  }
                  // F-73 (MC-header): the header search keeps the Cellars
                  // scope; F-211: it is the shelf's one field and searches
                  // this cellar, "Search <cellar>" as the board draws.
                  search={headerSearch}
                  actions={
                    canEdit ? (
                      <>
                        {/* F-71: the board's outlined Share, beside Edit. */}
                        <Button
                          variant="outline"
                          data-slot="cellar-share"
                          onClick={() => void shareCellar(cellarId, cellarName)}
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
                  show={compact}
                  cellarName={cellarName}
                  countLine={countLine}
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
              <header
                data-slot="cellar-list-top"
                className={cn(
                  "-mx-4 flex flex-col gap-3 bg-background px-4 pt-3 pb-1 md:pt-1",
                  // V1-23: the bulk bar stays in reach down a long shelf. The
                  // scroller pads 16, and sticky counts from inside it.
                  picking !== null && "sticky -top-4 z-20 md:py-3",
                )}
              >
                <div
                  ref={titleRef}
                  className="flex min-h-11 flex-wrap items-center gap-2 md:hidden"
                >
                  {/* F-49: AppBar's Back and title, as every pushed page. */}
                  <div
                    className={cn(
                      "flex min-w-0 flex-1 flex-col",
                      longName && "basis-full",
                    )}
                  >
                    <AppBar
                      parent="/cellars"
                      backLabel="Back to Cellars"
                      // CELLAR-38: a long name takes two lines, or three
                      // with Edit on the line below (V3-25).
                      title={
                        <h1
                          className={cn(
                            "t-screen m-0 ml-1 text-ink",
                            longName ? "line-clamp-3" : "line-clamp-2",
                          )}
                        >
                          {cellarName}
                        </h1>
                      }
                    />
                    {!longName && phoneMeta}
                  </div>
                  {longName && (
                    <div className="flex min-w-0 flex-1 flex-col">
                      {phoneMeta}
                    </div>
                  )}
                  {canEdit && !desktop && (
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
                </div>
                {!cellarEmpty && picking !== null ? (
                  <SelectBar
                    cellarId={cellarId}
                    canEdit={canEdit}
                    picked={pickedTiles}
                    all={order}
                    onSelectAll={pickAll}
                    onClear={clearPicks}
                  />
                ) : (
                  !cellarEmpty && (
                    <div
                      data-slot="cellar-list-toolbar"
                      // H-17: beside the pane the strip and the controls take
                      // a line each, never run under it.
                      className="flex flex-col gap-3 md:flex-row md:flex-wrap md:items-center md:gap-2"
                    >
                      <div className="flex items-center gap-2 md:order-2 md:ml-auto">
                        {/* F-211: phone only; on desktop the header's
                            field searches the shelf. */}
                        {!desktop && (
                          // F-261: the server renders with `desktop`
                          // false, so CSS hides it from md until then.
                          <div className="@container min-w-0 flex-1 md:hidden">
                            <SearchField
                              aria-label="Search this cellar"
                              placeholder="Search"
                              defaultValue={search}
                              debounceTimeout={300}
                              searching={pending}
                              onDebounced={(value) =>
                                void setSearch(
                                  value.trim() === "" ? null : value,
                                )
                              }
                              // VA-8: with no room for the whole word
                              // (320 wide), the magnifier says it alone.
                              className="@max-[8.25rem]:[&_input]:placeholder:text-transparent"
                            />
                          </div>
                        )}
                        {canPick && !finishedView && (
                          <Button
                            ref={selectRef}
                            variant="outline"
                            data-slot="cellar-select"
                            onClick={() => {
                              feedback("press");
                              sel.closePane();
                              setPicking(new Set());
                            }}
                          >
                            Select
                          </Button>
                        )}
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
                          sortedBy={sortedBy}
                          // F-156/F-157 (W2-10, Q-21): a search keeps the
                          // shelf's sort and its name; it never flips to Match.
                          searching={false}
                          open={arrangeOpen}
                          onOpenChange={setArrangeOpen}
                        />
                        {/* FI2-23: the Finished diary has no tiles to toggle. */}
                        {!finishedView && (
                          <SegmentedControl
                            aria-label="View"
                            value={view}
                            onValueChange={setView}
                            options={desktop ? DESK_VIEWS : VIEWS}
                            className="w-[92px] shrink-0 [&_[role=radio]>span:not(:has(svg))]:sr-only"
                          />
                        )}
                      </div>
                      {status !== "in-cellar" && (
                        <button
                          type="button"
                          aria-pressed="true"
                          aria-label={`${statusLabel}, show what is in the cellar`}
                          data-slot="cellar-status-chip"
                          onClick={() => {
                            feedback("tick");
                            void setStatus(null);
                          }}
                          className="t-cap flex h-11 items-center gap-1.5 self-start rounded-md border border-ink bg-sel px-3 text-ink outline-none focus-visible:outline-2 focus-visible:outline-solid focus-visible:outline-act-ink focus-visible:outline-offset-2 md:order-1 md:self-center"
                        >
                          {statusLabel}
                          <Close aria-hidden className="size-4" />
                        </button>
                      )}
                      {/* Cellars-Shelves `no-match`: a search that finds
                          nothing here draws no strip. */}
                      {body === undefined &&
                        bottles.length > 0 &&
                        !(searching && empty) && (
                          // biome-ignore lint/a11y/useSemanticElements: a group of toggle buttons, not a form fieldset.
                          <div
                            role="group"
                            aria-label="Show only"
                            className="flex min-w-0 gap-2 md:order-1 md:max-w-full"
                          >
                            {/* CELLAR-22: Open and a kind are two choices. */}
                            <CountFilters<"OPEN">
                              aria-label="Open"
                              lead={counts.open}
                              cells={[]}
                              value={filter.open ? "OPEN" : null}
                              onValueChange={(next) =>
                                setFilter({ ...filter, open: next !== null })
                              }
                              className={cn(
                                "shrink-0",
                                counts.open.count === 0 && "hidden",
                              )}
                            />
                            <CountFilters<ApiItemType>
                              aria-label="Kind"
                              all={counts.all}
                              cells={counts.kinds}
                              value={filter.type}
                              onValueChange={(type) =>
                                setFilter({ ...filter, type, style: null })
                              }
                              // F-66 (W-b-1): each cell keeps its words and a
                              // 44 px target; a strip wider than its line
                              // scrolls.
                              className="min-w-0 flex-1 md:[&_button]:min-w-16 md:[&_button]:px-2"
                            />
                          </div>
                        )}
                      {/* FRESH-2: Wine chosen, then red, white, sparkling. */}
                      {body === undefined &&
                        !(searching && empty) &&
                        (wineStyles.length > 1 || filter.style !== null) && (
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
                            onValueChange={(style) =>
                              setFilter({ ...filter, style })
                            }
                            className="min-w-0 md:order-3 md:max-w-full md:[&_button]:min-w-16 md:[&_button]:px-2"
                          />
                        )}
                    </div>
                  )
                )}
              </header>

              {/* FI2-23 (Add-bottle `fin.has`: not while filtering): the
                  row is the shelf's, not a search's or the diary's. */}
              {!searching && !finishedView && !filtered && needsDetails > 0 && (
                <ToFinishRow
                  count={needsDetails}
                  href={`/to-finish?cellar=${cellarId}`}
                />
              )}

              {makerHit !== null && (
                <Link
                  href={makerHit.href}
                  data-slot="cellar-search-maker"
                  className="flex min-h-14 items-center gap-3 rounded-md border border-edge bg-card px-3 py-2 text-ink outline-none focus-visible:outline-2 focus-visible:outline-solid focus-visible:outline-act-ink"
                >
                  <Factory aria-hidden className="size-5 shrink-0 text-ink-2" />
                  <span className="flex min-w-0 flex-1 flex-col">
                    <span className="t-head line-clamp-1">{makerHit.name}</span>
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
                body
              ) : empty ? (
                searching ? (
                  // CEL-39: a match in another cellar leads; the no-match block
                  // shows only when nothing matches anywhere.
                  <div
                    data-slot="cellar-search-none"
                    className="group/none flex flex-col gap-4 has-[[data-slot=cellar-search-elsewhere]]:[&_[data-slot=cellar-no-match]]:hidden"
                  >
                    {/* FRESH-4: said before another cellar's matches. */}
                    <p
                      data-slot="cellar-search-none-here"
                      className="t-body m-0 hidden text-ink-2 group-has-[[data-slot=cellar-search-elsewhere]]/none:block"
                    >
                      Nothing in {cellarName} matches “{search.trim()}”
                    </p>
                    {elsewhere}
                    <NoMatch
                      title={noMatchTitle(search, kinds)}
                      description={
                        canEdit ? "Check the spelling, or add it." : undefined
                      }
                      addTo={canEdit ? cellarId : undefined}
                      name={search.trim()}
                      action="Clear search"
                      onAction={clearSearch}
                    />
                  </div>
                ) : filtered ? (
                  <NoMatch
                    title={
                      filter.open && filter.type === null
                        ? "Nothing open"
                        : "No bottle here"
                    }
                    action="Show all"
                    onAction={() => setFilter(NO_FILTER)}
                  />
                ) : (
                  // CELLAR-15: everything in it is finished.
                  <EmptyShelf
                    cellarId={cellarId}
                    cellarName={cellarName}
                    canAdd={canEdit}
                    finished={statusCounts.finished}
                    onShowFinished={() => {
                      feedback("tick");
                      void setStatus("finished");
                    }}
                  />
                )
              ) : tableOn ? (
                <ShelfTable
                  sections={shownSections}
                  sort={tableSort}
                  onSort={setTableSort}
                  onOpen={onOpen}
                  selectedKey={selected}
                  picked={picking}
                  onPick={canPick ? pick : undefined}
                  onPickAll={
                    canPick
                      ? (all) => (all ? pickAll() : clearPicks())
                      : undefined
                  }
                  onEdit={canEdit ? setRateTarget : undefined}
                  onClear={canEdit ? clearRating : undefined}
                  onRate={
                    canEdit
                      ? (bottle, score) => {
                          if (
                            !tableWrites.ready ||
                            rateTarget?.key !== bottle.key
                          ) {
                            notify("Reading your rating, try again");
                            return;
                          }
                          tableWrites.rate(bottle, score);
                        }
                      : undefined
                  }
                />
              ) : shelves !== null ? (
                <Shelves
                  shelves={shelves}
                  onSeeAll={(shelf) => {
                    feedback("tick");
                    setArrangement(shelf.seeAll.arrangement);
                    setFilter(shelf.seeAll.filter);
                  }}
                  onPeek={onPeek}
                  onOpen={desktop ? onOpen : undefined}
                  selectedKey={selected}
                  selectedBy="keyboard"
                />
              ) : (
                <>
                  {addedToday.length > 0 && (
                    <AddedToday
                      bottles={addedToday}
                      view={view}
                      onPeek={onPeek}
                      onOpen={desktop ? onOpen : undefined}
                    />
                  )}
                  <ListBody
                    sections={sections}
                    view={view}
                    onPeek={onPeek}
                    onOpen={desktop ? onOpen : undefined}
                    selectedKey={selected}
                    selectedBy="keyboard"
                    onJump={openJump}
                    flat={desktop}
                    picked={picking}
                    onPick={canPick ? pick : undefined}
                  />
                </>
              )}

              {!(empty && searching) && elsewhere}
            </div>

            {desktop && paneBottle !== undefined && (
              <div
                // VK-4: a picked row with no pane open leaves this empty, and
                // its negative margin then widened the shelf past the gutter.
                className="sticky -top-4 -my-4 -mr-4 h-[calc(100dvh-4.75rem)] shrink-0 empty:hidden"
              >
                <BottlePane
                  bottle={paneBottle}
                  cellarId={cellarId}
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
                  // F-256 (V3-fid-2): where it is on the shelf, in the
                  // header's bottles (DESK-27), or the table's rows (VQ-13);
                  // and the page row at the end.
                  position={positionLabel(
                    byKey.get(paneBottle.key)?.index ?? 0,
                    order,
                    tableOn ? (rows) => rows.length : countShown,
                  )}
                  pageHref={linkOf(paneBottle.href)}
                />
              </div>
            )}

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
                        pick(selected, false);
                      }
                    : undefined
                }
                onPickAll={canPick ? pickAll : undefined}
                onToggleView={() => {
                  feedback("tick");
                  setView(view === "tiles" ? "rows" : "tiles");
                }}
                onArrange={() => setArrangeOpen(true)}
                onEdit={canEdit ? () => setEditOpen(true) : undefined}
                onFavourite={() => {
                  if (paneBottle === undefined || !canEdit) return false;
                  keyWrites.favourite(paneBottle);
                }}
                group={canEdit ? SHELF_KEYS : FRIEND_SHELF_KEYS}
              />
            )}
            {picking !== null && <PickEscape onEscape={clearPicks} />}

            <QuickLook
              open={peek !== null}
              onOpenChange={(open) => {
                if (!open) setPeek(null);
              }}
              items={peekItems}
              index={peek ?? 0}
              onIndexChange={setPeek}
            />
            {canEdit && (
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
                arrangement === "maker" ? "Jump to a maker" : "Jump to a letter"
              }
              letters={letters}
              onJump={jump}
            />
          </div>
        </ShelfVisitorContext.Provider>
      </ShelfHrefContext.Provider>
    </ListOverlayContext.Provider>
  );
}

/**
 * "Added today" (Add-bottle `landed`; ADD-67, RSH-3): a rail of 160 tiles
 * badged "New" over the shelf, so a fresh add lands somewhere visible.
 */
export function AddedToday({
  bottles,
  view = "tiles",
  onPeek,
  onOpen,
}: {
  bottles: readonly ListBottle[];
  /** Under Rows it is rows too (V3-23). */
  view?: View;
  onPeek: (key: string) => void;
  onOpen?: (key: string) => void;
}) {
  return (
    <section
      aria-label="Added today"
      data-slot="cellar-added-today"
      className="flex flex-col gap-3"
    >
      <h2 className="m-0 flex min-h-11 items-center gap-2">
        <span className={CELLARS_SECTION_HEAD}>Added today</span>
        <span className="t-cap tabular text-ink-3">{bottleTotal(bottles)}</span>
      </h2>
      {view === "rows" ? (
        <div className="flex flex-col divide-y divide-rule overflow-hidden rounded-md bg-card">
          {bottles.map((bottle) => (
            <ListRow
              key={bottle.key}
              bottle={bottle}
              anchor={false}
              onPeek={onPeek}
              onOpen={onOpen}
              selected={null}
            />
          ))}
        </div>
      ) : (
        <div className="-mx-4 flex snap-x scroll-px-4 gap-4 overflow-x-auto px-4 pb-1">
          {bottles.map((bottle) => (
            // F-130 (W2-13): a grid column's width (half the shelf less half
            // the grid's 16 gap), so the rail's edges line up with the grid's.
            <div
              key={bottle.key}
              data-slot="cellar-added-today-tile"
              className="w-[calc(50%-0.5rem)] shrink-0 snap-start md:w-46"
            >
              <ListTile
                bottle={{ ...bottle, note: null }}
                badge={bottle.open ? undefined : "New"}
                anchor={false}
                onPeek={onPeek}
                onOpen={onOpen}
                selected={null}
              />
            </div>
          ))}
        </div>
      )}
    </section>
  );
}

/**
 * The shelf's compact bar (Add-bottle `cellar-scrolled`): back, the name and
 * the count on one line, pinned once the header has scrolled away. The name
 * goes to the top and the glass to the search (CELLAR-26). Inert while
 * hidden, so it is never tabbed to or read twice.
 */
function CompactBar({
  show,
  cellarName,
  countLine,
  onTop,
  onSearch,
}: {
  show: boolean;
  cellarName: string;
  countLine: string | null;
  onTop: () => void;
  onSearch?: () => void;
}) {
  return (
    <div className="sticky -top-4 z-20 -mx-4 -mt-4 -mb-4 h-0">
      <div
        data-slot="cellar-list-compact"
        data-show={show ? "" : undefined}
        inert={!show}
        className={cn(
          "flex h-14 items-center gap-2 border-hair border-b bg-background px-4 transition-[opacity,visibility] duration-(--ca-dur-short) ease-standard",
          // H-79: hidden, not only clear: its Back lies over the page's own.
          show ? "opacity-100" : "pointer-events-none invisible opacity-0",
        )}
      >
        <Link
          href="/cellars"
          aria-label="Cellars"
          className="-ml-2 flex size-11 shrink-0 items-center justify-center rounded-md text-ink outline-none focus-visible:outline-2 focus-visible:outline-solid focus-visible:outline-act-ink"
        >
          <ChevronLeft aria-hidden className="size-6" />
        </Link>
        <button
          type="button"
          aria-label={`${cellarName}, back to the top`}
          onClick={onTop}
          className="flex h-11 min-w-0 flex-1 items-center gap-2 rounded-md text-left outline-none focus-visible:outline-2 focus-visible:outline-solid focus-visible:outline-act-ink"
        >
          <span className="t-head min-w-24 flex-1 truncate text-ink">
            {cellarName}
          </span>
          {countLine !== null && (
            <span className="t-cap tabular min-w-0 truncate text-ink-2">
              {countLine}
            </span>
          )}
        </button>
        {onSearch !== undefined && (
          <IconButton
            aria-label="Search this cellar"
            className="-mr-2 shrink-0 text-ink"
            onClick={onSearch}
          >
            <Search aria-hidden />
          </IconButton>
        )}
      </div>
    </div>
  );
}

/**
 * The shelf's own keys beside MC-sel's (Cellars-desktop `keys`): arrows
 * follow the grid (DESK-40; J and K are next and previous), Space peeks in the pane, X ticks the selection, T switches
 * tiles and table, S opens Arrange, E edits the cellar, H favourites. ⌘A
 * and ⌘ Enter carry a modifier, which the app's dispatcher leaves to the
 * browser, so they listen on the window (never while typing or under an
 * overlay). A handler returning `false` declines the key.
 */
function ShelfKeys({
  paneOpen,
  onNext,
  onPrevious,
  onRow,
  onSpace,
  onNewTab,
  onPick,
  onPickAll,
  onToggleView,
  onArrange,
  onEdit,
  onFavourite,
  group,
}: {
  paneOpen: boolean;
  onNext: () => void;
  onPrevious: () => void;
  /** On tiles, a row down or up; the table's rows are next and previous. */
  onRow?: (step: 1 | -1) => void;
  onSpace: () => false | undefined;
  onNewTab: () => false | undefined;
  onPick?: () => false | undefined;
  onPickAll?: () => void;
  onToggleView: () => void;
  onArrange: () => void;
  onEdit?: () => void;
  onFavourite: () => false | undefined;
  group: KeyGroup;
}) {
  // The list's keys work under its own pane, not under anything higher.
  const live = () => openLayers() <= (paneOpen ? 1 : 0);
  const walk = (step: () => void) => () => {
    if (!live()) return false;
    step();
  };
  useAppKey(
    "ArrowDown",
    walk(() => (onRow === undefined ? onNext() : onRow(1))),
  );
  useAppKey("ArrowRight", walk(onNext));
  useAppKey(
    "ArrowUp",
    walk(() => (onRow === undefined ? onPrevious() : onRow(-1))),
  );
  useAppKey("ArrowLeft", walk(onPrevious));
  useAppKey(" ", () => (live() ? onSpace() : false));
  useAppKey("x", () => (live() && onPick !== undefined ? onPick() : false));
  useAppKey("t", () => (live() ? onToggleView() : false));
  useAppKey("s", () => (live() ? onArrange() : false));
  useAppKey("e", () => (live() && onEdit !== undefined ? onEdit() : false));
  useAppKey("h", () => (live() ? onFavourite() : false));
  usePageKeys(group);

  const latest = useRef({ onNewTab, onPickAll, live });
  latest.current = { onNewTab, onPickAll, live };
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (!(event.metaKey || event.ctrlKey) || event.altKey) return;
      if (event.defaultPrevented || isTyping(event.target)) return;
      const now = latest.current;
      if (!now.live()) return;
      const key = event.key.toLowerCase();
      if (key === "a" && now.onPickAll !== undefined) {
        event.preventDefault();
        now.onPickAll();
      } else if (key === "enter" && now.onNewTab() !== false) {
        event.preventDefault();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);
  return null;
}

/** Esc while selecting clears the ticks (the newest Escape handler wins). */
function PickEscape({ onEscape }: { onEscape: () => void }) {
  useAppKey("Escape", () => {
    if (openLayers() > 0) return false;
    feedback("tick");
    onEscape();
  });
  return null;
}
