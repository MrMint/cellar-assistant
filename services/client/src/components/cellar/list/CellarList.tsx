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
import {
  ChevronLeft,
  ChevronRight,
  Close,
  Edit,
  ListView,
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
import { Stars } from "@/components/app/parts/Stars";
import { SegmentedControl } from "@/components/app/SegmentedControl";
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
import { type JumpLetter, JumpSheet } from "./JumpSheet";
import {
  ListBody,
  NoMatch,
  sectionId,
  type ListView as View,
} from "./ListBody";
import {
  BottlePlate,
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
  filterBottles,
  hasDrinkBy,
  hasLocations,
  type ListBottle,
  type ListFilter,
  type ListSection,
  letterOf,
  lettersOf,
  makerHitOf,
  noMatchTitle,
  parseArrangement,
  parseListFilter,
  shelfCountLine,
  shelfItemHref,
  shelvesOf,
  stripCounts,
  withOwnerNotes,
} from "./model";
import { ListOverlayContext, useBottleKeyWrites, useListOverlay } from "./rate";
import { SelectBar } from "./SelectBar";
import {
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
        ? [{ ...section, bottles: exact, count: exact.length }]
        : []),
      {
        key: `${section.key}:similar`,
        title: "Similar",
        count: similar.length,
        average: null,
        bottles: similar,
      },
    ];
  });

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
  /** F-256: "n of m" in the head, the tile's place on the shelf. */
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
      photo={
        bottle.photoUrl ? (
          <Image
            src={bottle.photoUrl}
            alt=""
            fill
            sizes="440px"
            placeholder={getNextPlaceholder(bottle.photoPlaceholder)}
            className="object-cover"
          />
        ) : (
          <BottlePlate bottle={bottle} />
        )
      }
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
  // MC-landed (L25): a batch or import that just landed marks its rows.
  const [landedParam] = useQueryState(LANDED_PARAM, parseAsString);
  const landed = useMemo(() => parseLanded(landedParam), [landedParam]);

  const arrangement = parseArrangement(sortParam);
  const view: View = viewParam === "rows" ? "rows" : "tiles";
  const linkOf = useCallback(
    (href: string) => shelfItemHref(href, cellarId, arrangement),
    [cellarId, arrangement],
  );
  const filter = parseListFilter(typesParam, openParam);
  const searching = search.trim() !== "";

  // Activity is the server's order (CEL-26): to it or from it reads again.
  const setArrangement = (next: Arrangement) =>
    void setSortParam(
      next === "a-z" ? null : next,
      next === "activity" || arrangement === "activity"
        ? { shallow: false, startTransition }
        : undefined,
    );
  const setFilter = (next: ListFilter) => {
    void setOpenParam(next === "OPEN" ? "1" : null);
    void setTypesParam(next === null || next === "OPEN" ? null : [next]);
  };
  const setView = (next: View) =>
    void setViewParam(next === "rows" ? "rows" : null);

  const shown = useMemo(
    () => filterBottles(bottles, filter),
    [bottles, filter],
  );
  const counts = useMemo(() => stripCounts(bottles), [bottles]);
  // The "Added today" rail (ADD-67, RSH-3) over the plain A–Z shelf; the
  // day is read after mount (H-43: no server clock in the first paint).
  const [now, setNow] = useState<number | null>(null);
  useEffect(() => setNow(clockNow()), []);
  const addedToday = useMemo(() => {
    if (searching || filter !== null || arrangement !== "a-z") return [];
    if (landed.length > 0) {
      const ids = new Set(landed);
      const hit = bottles.filter(
        (b) => ids.has(b.key) || (b.bottleIds ?? []).some((id) => ids.has(id)),
      );
      if (hit.length > 0) return hit;
    }
    return now === null ? [] : addedTodayOf(bottles, now);
  }, [now, searching, filter, arrangement, bottles, landed]);
  const sections = useMemo(
    () =>
      splitByMatch(
        arrange(shown, arrangement === "shelves" ? "a-z" : arrangement),
      ).map((section) =>
        addedToday.length > 0 && section.key === "all"
          ? { ...section, title: "A to Z" }
          : section,
      ),
    [shown, arrangement, addedToday.length],
  );
  // Cellars-desktop `table`: the rows view from `md`, sorted by its heads.
  const tableOn = desktop && view === "rows";
  const [tableSortGiven, setTableSort] = useState<TableSort | null>(null);
  // A new arrangement is a new order: the heads follow it again.
  // biome-ignore lint/correctness/useExhaustiveDependencies: reset on change
  useEffect(() => setTableSort(null), [arrangement]);
  const tableSort = tableSortGiven ?? tableSortOf(arrangement);
  const shownSections = useMemo(
    () => (tableOn ? sortSections(sections, tableSort) : sections),
    [tableOn, sections, tableSort],
  );
  const shelves = useMemo(
    () =>
      arrangement === "shelves" && !searching && !tableOn
        ? shelvesOf(shown)
        : null,
    [shown, arrangement, searching, tableOn],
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
  // The keys move the selection: keep its tile or row in view.
  useEffect(() => {
    if (selected === null) return;
    document
      .getElementById(tileId(selected))
      ?.scrollIntoView?.({ block: "nearest" });
  }, [selected]);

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
      for (const section of sections) {
        const letter = letterOf(section.title ?? "");
        const entry = found.get(letter);
        if (entry === undefined) {
          found.set(letter, {
            letter,
            count: section.count,
            target: sectionId(section.key),
          });
        } else {
          entry.count += section.count;
        }
      }
      return Array.from(found.values());
    }
    return lettersOf(shown).map((entry) => ({
      letter: entry.letter,
      count: entry.count,
      target: tileId(entry.firstKey),
    }));
  }, [grouped, sections, shown]);
  // F-126 (FR-10): a shelf you can't edit is a friend's: its tiles show the
  // owner's rating, read-only.
  const visitor = useMemo(
    () => (canEdit ? null : { ownerName: ownerName ?? null }),
    [canEdit, ownerName],
  );
  // CELLAR-9, CELLAR-10: the owner's own locations and dates.
  const without = useMemo<Arrangement[]>(
    () => [
      ...(canEdit && hasLocations(bottles) ? [] : (["location"] as const)),
      ...(canEdit && hasDrinkBy(bottles) ? [] : (["drink-by"] as const)),
    ],
    [canEdit, bottles],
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
            {bottle.photoUrl ? (
              <Image
                src={bottle.photoUrl}
                alt=""
                fill
                sizes="100vw"
                placeholder={getNextPlaceholder(bottle.photoPlaceholder)}
                className="object-cover"
              />
            ) : (
              <BottlePlate bottle={bottle} />
            )}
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
  // F-158: "· N match" while a search or a filter narrows the shelf (the
  // tiles found by name; "Similar" ones are not matches).
  const matched =
    body !== undefined
      ? null
      : searching
        ? shown.filter((b) => b.match !== "MEANING").length
        : filter !== null && shown.length !== bottles.length
          ? shown.length
          : null;
  const countLine = cellarEmpty
    ? null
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
  const clearSearch = () => {
    feedback("tick");
    // F-262 (FR-24, walk-b N5): the no-match state's Clear search goes with
    // the words, so focus moves first to the shelf's field: the header's on
    // a desk (F-211), the toolbar's on a phone.
    document
      .querySelector<HTMLElement>(
        desktop
          ? '[data-slot="header-search"] [role="combobox"]'
          : '[data-slot="cellar-list-toolbar"] input[type="search"]',
      )
      ?.focus();
    void setSearch(null);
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
          <div className="md:flex md:items-start" data-slot="cellar-list">
            <div className="flex min-w-0 flex-1 flex-col gap-4">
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
                  title={cellarName}
                  meta={countLine ?? undefined}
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
                />
              )}
              <header
                data-slot="cellar-list-top"
                className="-mx-4 flex flex-col gap-3 bg-background px-4 pt-3 pb-1 md:pt-1"
              >
                <div
                  ref={titleRef}
                  className="flex min-h-11 items-center gap-2 md:hidden"
                >
                  {/* F-49: AppBar's Back and title, as every pushed page. */}
                  <div className="flex min-w-0 flex-1 flex-col">
                    <AppBar
                      parent="/cellars"
                      backLabel="Back to Cellars"
                      title={cellarName}
                    />
                    {countLine !== null && (
                      <span
                        className="t-cap tabular text-ink-2"
                        data-slot="cellar-list-count"
                      >
                        {countLine}
                      </span>
                    )}
                  </div>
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
                      className="flex flex-col gap-3 md:flex-row md:items-center md:gap-2"
                    >
                      <div className="flex items-center gap-2 md:order-2 md:ml-auto">
                        {/* F-211: phone only; on desktop the header's
                            field searches the shelf. */}
                        {!desktop && (
                          <SearchField
                            aria-label="Search this cellar"
                            placeholder="Search"
                            defaultValue={search}
                            debounceTimeout={300}
                            searching={pending}
                            onDebounced={(value) =>
                              void setSearch(value.trim() === "" ? null : value)
                            }
                            // F-261: the server renders with `desktop`
                            // false, so CSS hides it from md until then.
                            className="min-w-0 flex-1 md:hidden"
                          />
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
                          onArrangementChange={setArrangement}
                          status={status}
                          onStatusChange={(next) =>
                            void setStatus(next === "in-cellar" ? null : next)
                          }
                          statusCounts={statusCounts}
                          onJump={openJump}
                          without={without}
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
                      {body === undefined && !(searching && empty) && (
                        <CountFilters<"OPEN" | ApiItemType>
                          aria-label="Show only"
                          lead={counts.open}
                          all={{ label: "All", count: bottleTotal(bottles) }}
                          cells={counts.kinds}
                          value={filter}
                          onValueChange={setFilter}
                          // F-66 (W-b-1): at a desk the strip sits in a row
                          // beside the search; each cell keeps its words and
                          // a 44 px target rather than sharing what is left.
                          className="md:order-1 md:shrink-0 md:[&_button]:min-w-16 md:[&_button]:px-2"
                        />
                      )}
                    </div>
                  )
                )}
              </header>

              {/* FI2-23 (Add-bottle `fin.has`: not while filtering): the
                  row is the shelf's, not a search's or the diary's. */}
              {!searching &&
                !finishedView &&
                filter === null &&
                needsDetails > 0 && (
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
                    className="flex flex-col gap-4 has-[[data-slot=cellar-search-elsewhere]]:[&_[data-slot=cellar-no-match]]:hidden"
                  >
                    {elsewhere}
                    <NoMatch
                      title={noMatchTitle(search, kinds)}
                      description={
                        canEdit ? "Check the spelling, or add it." : undefined
                      }
                      addTo={canEdit ? cellarId : undefined}
                      action="Clear search"
                      onAction={clearSearch}
                    />
                  </div>
                ) : (
                  <NoMatch
                    title={
                      filter === "OPEN" ? "Nothing open" : "No bottle here"
                    }
                    action="Show all"
                    onAction={() => setFilter(null)}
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
              <div className="sticky top-0 -my-4 -mr-4 ml-4 h-dvh shrink-0">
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
                  // F-256 (V3-fid-2): where it is on the shelf, by tile, as
                  // J and K step; and the page row at the body's end.
                  position={`${(byKey.get(paneBottle.key)?.index ?? 0) + 1} of ${order.length}`}
                  pageHref={linkOf(paneBottle.href)}
                />
              </div>
            )}

            {keysOn && (
              <ShelfKeys
                paneOpen={sel.paneOpen}
                onNext={sel.next}
                onPrevious={sel.previous}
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
              title={grouped ? "Jump to a maker" : "Jump to a letter"}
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
  onPeek,
  onOpen,
}: {
  bottles: readonly ListBottle[];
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
        <span className="font-light text-ink text-xl leading-6">
          Added today
        </span>
        <span className="t-cap tabular text-ink-3">{bottles.length}</span>
      </h2>
      <div className="-mx-4 flex snap-x gap-4 overflow-x-auto px-4 pb-1">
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
    </section>
  );
}

/**
 * The shelf's compact bar (Add-bottle `cellar-scrolled`): back, the name and
 * the count on one line, pinned once the header has scrolled away. Inert
 * while hidden, so it is never tabbed to or read twice.
 */
function CompactBar({
  show,
  cellarName,
  countLine,
}: {
  show: boolean;
  cellarName: string;
  countLine: string | null;
}) {
  return (
    <div className="sticky -top-4 z-20 -mx-4 -mt-4 -mb-4 h-0">
      <div
        data-slot="cellar-list-compact"
        data-show={show ? "" : undefined}
        inert={!show}
        className={cn(
          "flex h-14 items-center gap-2 border-hair border-b bg-background px-4 transition-opacity duration-(--ca-dur-short) ease-standard",
          show ? "opacity-100" : "pointer-events-none opacity-0",
        )}
      >
        <Link
          href="/cellars"
          aria-label="Cellars"
          className="-ml-2 flex size-11 shrink-0 items-center justify-center rounded-md text-ink outline-none focus-visible:outline-2 focus-visible:outline-solid focus-visible:outline-act-ink"
        >
          <ChevronLeft aria-hidden className="size-6" />
        </Link>
        <span className="t-head min-w-0 flex-1 truncate text-ink">
          {cellarName}
        </span>
        {countLine !== null && (
          <span className="t-cap tabular shrink-0 text-ink-2">{countLine}</span>
        )}
      </div>
    </div>
  );
}

/**
 * The shelf's own keys beside MC-sel's (Cellars-desktop `keys`): arrows walk
 * like J and K, Space peeks in the pane, X ticks the selection, T switches
 * tiles and table, S opens Arrange, E edits the cellar, H favourites. ⌘A
 * and ⌘ Enter carry a modifier, which the app's dispatcher leaves to the
 * browser, so they listen on the window (never while typing or under an
 * overlay). A handler returning `false` declines the key.
 */
function ShelfKeys({
  paneOpen,
  onNext,
  onPrevious,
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
  useAppKey("ArrowDown", walk(onNext));
  useAppKey("ArrowRight", walk(onNext));
  useAppKey("ArrowUp", walk(onPrevious));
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
