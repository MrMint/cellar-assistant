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

import dynamic from "next/dynamic";
import { parseAsStringLiteral, useQueryState } from "nuqs";
import {
  type ReactNode,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import { useQuery } from "urql";
import { ActionBar } from "@/components/app/ActionBar";
import { AppBar } from "@/components/app/AppBar";
import { BottomSheet } from "@/components/app/BottomSheet";
import { ConfirmSheet } from "@/components/app/ConfirmSheet";
import { EmptyState } from "@/components/app/EmptyState";
import { FilterChip } from "@/components/app/FilterChip";
import { IconButton } from "@/components/app/IconButton";
import {
  Add,
  Arrange,
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Close,
  Edit,
  Filter,
  ICON_STROKE,
  Lists,
  MapIcon,
  More,
  MyLocation,
  Redo,
  Search,
  ShareOut,
  Undo,
} from "@/components/app/icons";
import { Link } from "@/components/app/Link";
import { notify } from "@/components/app/notify";
import {
  type KeyGroup,
  useAppKey,
  usePageKeys,
} from "@/components/app/overlays/app-keys";
import { afterHistorySettles } from "@/components/app/overlays/layers";
import {
  rowFocusTarget,
  useListSelection,
} from "@/components/app/overlays/list-selection";
import { PermissionRequest } from "@/components/app/overlays/PermissionRequest";
import {
  BandMarker,
  type Band as RankedBand,
} from "@/components/app/parts/Rank";
import { ResponsiveDialog } from "@/components/app/ResponsiveDialog";
import { MorphTitle } from "@/components/app/RouteTransition";
import { UserAvatar } from "@/components/app/UserAvatar";
import { useNavigate } from "@/components/app/useNavigate";
import { HomeNearbyPlacesQuery } from "@/components/home/queries";
import { distanceWords } from "@/components/map/core/map-places";
import { useGeolocation } from "@/components/map/hooks/useGeolocation";
import type { PlaceResult } from "@/components/map/types";
import { ListShareSheet } from "@/components/share/ListShareSheet";
import { DesktopHeaderContent } from "@/components/shell/DesktopHeader";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Tabs, TabsContent } from "@/components/ui/tabs";
import { formatDistanceIn, useUnits } from "@/components/user/units";
import { useBackgroundRefresh } from "@/hooks/useBackgroundRefresh";
import { breakpointUp, useMediaQuery } from "@/hooks/useMediaQuery";
import { unwrapResult } from "@/lib/api/result";
import { feedback } from "@/lib/feedback";
import { cn } from "@/lib/utils";
import { type AddEntryCandidate, AddEntryModal } from "./AddEntryModal";
import { isValidListType, useTierListActions } from "./actions";
import {
  bandMapOf,
  distanceFrom,
  FACET_TITLES,
  type FacetKey,
  facetKeysFor,
  facetOptions,
  filterChips,
  filterCount,
  type ListFilter,
  matchesFilter,
  type NearRadius,
  NO_FILTER,
  nearLabel,
  nearRadiiFor,
  onListHrefs,
  placeEntrySubtitle,
  rankOf,
  toggleFacet,
  withoutChip,
} from "./adapter";
import {
  type AddEntrySection,
  addedMessage,
  firstPhotoOf,
  type SuggestionNode,
  suggestionSections,
} from "./add-entry";
import { entryNoun } from "./constants";
import { AddPlacesDialog } from "./desktop/AddPlacesDialog";
import { ComparePane } from "./desktop/ComparePane";
import { ListFilterNoMatch, ListFilterPanel } from "./desktop/ListFilterPanel";
import { ListInsightsColumn } from "./desktop/ListInsightsColumn";
import { ListMenu } from "./desktop/ListMenu";
import { ListSortPopover } from "./desktop/ListSortPopover";
import { PairwiseDialog } from "./desktop/PairwiseDialog";
import { type AddPlaceSection, swapCalls } from "./desktop/panels";
import {
  bandForScore,
  historyActionLabel,
  historyStepMessage,
  stepSeq,
  type TierListHistoryView,
} from "./history";
import { TierListInsightsPanel } from "./insights/TierListInsightsPanel";
import { ListDetailsSheet } from "./lists/ListSheets";
import { usePullToSearch } from "./pull-to-search";
import {
  LIST_ENTRY_CAP,
  SUGGESTIONS_PAGE_SIZE,
  TierListAddSuggestionsQuery,
  TierListPlacePickerQuery,
  TierListWherePickQuery,
} from "./queries";
import {
  type BoardOrder,
  entryOfHref,
  matchesQuery,
  ORDER_LABELS,
  type RankedRow,
  TIER_LIST_EDIT_TOAST,
  TierListView,
} from "./TierListView";
import type {
  TierListData,
  TierListInsightsData,
  TierListItemDisplay,
} from "./types";

interface TierListViewPageProps {
  data: TierListData;
  insightsData: TierListInsightsData;
  /**
   * L26: the desktop page reads the whole list up to a cap. When the list
   * holds more, how many it holds, so the page can say so; else null.
   */
  cappedTotal?: number | null;
  /**
   * F-96: when the list itself last changed (its name, privacy,
   * description: `TierList.updatedAt`). The meta line's "Updated" is the
   * later of this and when its entries last changed (`contentUpdatedAt`).
   */
  updatedAt?: string | null;
}

/**
 * F-96 (DSB-58): "Updated Nov 30", from the later of the dates given (an
 * unreadable one is skipped), with the year when it is not this year's;
 * null with none. `local` takes the viewer's calendar day: pass it only
 * after hydration (F-41).
 */
export function updatedWords(
  dates: readonly (string | null | undefined)[],
  now: Date = new Date(),
  local = false,
): string | null {
  let latest: number | null = null;
  for (const date of dates) {
    const at =
      date === null || date === undefined ? Number.NaN : Date.parse(date);
    if (!Number.isNaN(at) && (latest === null || at > latest)) latest = at;
  }
  if (latest === null) return null;
  // Never `Intl`/`toLocale*`: the server and the browser must write the
  // same first text (React #418, `hydration-safety.test`). So the first
  // render reads UTC parts; once mounted (`local`), the viewer's own
  // calendar day, so an evening edit west of UTC is not tomorrow (F-41).
  const when = new Date(latest);
  const month = local ? when.getMonth() : when.getUTCMonth();
  const date = local ? when.getDate() : when.getUTCDate();
  const day = `${MONTHS[month] ?? ""} ${date}`;
  const year = local ? when.getFullYear() : when.getUTCFullYear();
  return year === (local ? now.getFullYear() : now.getUTCFullYear())
    ? `Updated ${day}`
    : `Updated ${day}, ${year}`;
}

/**
 * F-58: the ⋯ button's label names what its sheet holds for this list
 * (Show on the map for a place list only, Share, Details for the owner),
 * so a beer list never promises a map.
 */
export function moreLabel(holds: {
  order?: boolean;
  map: boolean;
  share: boolean;
  details: boolean;
}): string {
  const words = [
    holds.order ? "edit order" : null,
    holds.map ? "map" : null,
    holds.share ? "share" : null,
    holds.details ? "details" : null,
  ].filter((word) => word !== null);
  return words.length > 0
    ? `More for this list: ${words.join(", ")}`
    : "More for this list";
}

/** `useSyncExternalStore` for a value that never changes once mounted. */
const noSubscribe = () => () => {};

const MONTHS = [
  "Jan",
  "Feb",
  "Mar",
  "Apr",
  "May",
  "Jun",
  "Jul",
  "Aug",
  "Sep",
  "Oct",
  "Nov",
  "Dec",
] as const;

/**
 * Map's place pane (MC-placepane, L12), loaded when a desktop row opens it:
 * the map's modules stay out of the phone's list page.
 */
const MapPlacePane = dynamic(
  () =>
    import("@/components/map/desktop/MapPlacePane").then(
      (module) => module.MapPlacePane,
    ),
  { ssr: false },
);

/** DESK-18: this device's choice to keep a list's Insights column hidden. */
const INSIGHTS_HIDDEN_KEY = "cellar.list-insights-hidden";
const readInsightsHidden = (): boolean => {
  try {
    return window.localStorage.getItem(INSIGHTS_HIDDEN_KEY) === "1";
  } catch {
    return false; // storage unavailable: shown, as on a first visit
  }
};
const keepInsightsHidden = (hidden: boolean): void => {
  try {
    if (hidden) window.localStorage.setItem(INSIGHTS_HIDDEN_KEY, "1");
    else window.localStorage.removeItem(INSIGHTS_HIDDEN_KEY);
  } catch {
    // storage unavailable: the choice lasts this page load
  }
};

/** Every order the desktop popover draws (`ordersFor` says which apply). */
const ALL_ORDERS: readonly BoardOrder[] = ["rank", "near", "city", "crowd"];

/** DSB-68 / Lists-desktop `keys`: what the keys dialog lists on a list. */
const ON_THIS_LIST_KEYS: KeyGroup = {
  title: "On this list",
  rows: [
    { keys: "J K", does: "Next, previous row" },
    { keys: "Enter", does: "Open the page" },
    { keys: "Space", does: "Open in the pane" },
    { keys: "[ ]", does: "Band before, after" },
    { keys: "S", does: "Order" },
    { keys: "X", does: "Filter" },
    { keys: "I", does: "Show or hide Insights" },
    { keys: "E", does: "Edit order" },
    { keys: "A", does: "Add" },
    { keys: "⌘ click", does: "Pick a row" },
    { keys: "C", does: "Compare the two picked" },
  ],
};
const IN_EDIT_ORDER_KEYS: KeyGroup = {
  title: "In Edit order",
  rows: [
    { keys: "J K", does: "Pick next, previous" },
    { keys: "Alt ↑ ↓", does: "Move up, down" },
    { keys: "Alt ⇧ ↑ ↓", does: "Top, end of the band" },
    { keys: "5 – 1", does: "Move to that band" },
    { keys: "Delete", does: "Remove" },
    { keys: "⌘ Z  ⇧ ⌘ Z", does: "Undo, redo" },
    { keys: "Esc", does: "Done" },
  ],
};

/** The desktop toolbar's buttons: 44 tall, outlined unless the one solid. */
const TOOL = "h-11 shrink-0";

/** Edit order's keycap strip (Lists-desktop `edit-order`). */
/** 1350 -> "1,350", without a locale (hydration-safe: no toLocale*). */
function thousands(n: number): string {
  return String(n).replace(/\B(?=(\d{3})+(?!\d))/g, ",");
}

function KeyHint({ keys, does }: { keys: readonly string[]; does: string }) {
  return (
    <span className="inline-flex items-center gap-1">
      {keys.map((key) =>
        key === "–" ? (
          <span key={key} aria-hidden>
            –
          </span>
        ) : (
          <kbd
            key={key}
            className="t-micro tabular inline-flex h-6 min-w-6 items-center justify-center rounded-sm border border-edge-2 px-1.5 text-ink-2"
          >
            {key}
          </kbd>
        ),
      )}
      <span className="ml-1">{does}</span>
    </span>
  );
}

/** F-221: a place picked to measure from while location is off. */
type WherePicked = {
  id: string;
  name: string;
  subtitle: string;
  latitude: number;
  longitude: number;
};

/**
 * F-221: how to turn location back on. A web page cannot open the device's
 * Settings, so it says where the switch is.
 */
const LOCATION_HELP_STEPS = [
  "Open this site's settings: the icon beside the address",
  "Set Location to Allow",
  "Come back and tap Near me",
] as const;

/** LST-10: who sees the list, in Settings' words (FR-7). */
export const PRIVACY_WORDS: Readonly<Record<string, string>> = {
  PRIVATE: "Private",
  FRIENDS: "Friends",
  PUBLIC: "Public",
};

/**
 * LST-23 / A11Y-3: a 44 segment in a 46 strip with the edge-2 group outline;
 * the selected one is the `sel` fill with an ink outline, never teal.
 */
const TRIGGER =
  "t-head h-11 flex-1 rounded-segment text-ink-3 outline-none focus-visible:outline-2 focus-visible:outline-solid focus-visible:outline-act-ink aria-pressed:bg-sel aria-pressed:text-ink aria-pressed:inset-ring aria-pressed:inset-ring-ink";

/** A sheet row: 56 tall, its divider inset at the text (A123). */
const SHEET_ROW =
  "flex min-h-14 w-full items-center gap-4 text-left text-ink outline-none focus-visible:outline-2 focus-visible:outline-solid focus-visible:outline-act-ink";

/** How many chips a Filter group shows before "N more" (A134). */
const GROUP_CHIPS = 6;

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

/** A swap's Undo that could move neither entry back (H-29). */
const SWAP_STAYS = "This list changed somewhere else. The swap stays.";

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

/**
 * F-93: the place pane's `place`, from the row that opened it, so the pane
 * is announced by the place's name, not "Place". Only with what the row
 * really holds (its name, kind and position); none without a position.
 */
export function withPanePlace(
  item: TierListItemDisplay | undefined,
  placeId: string,
): { place?: PlaceResult; addedAt?: string } {
  // F-142: when the place joined this list, for the pane's "Added".
  const added =
    item?.addedAt === null || item?.addedAt === undefined
      ? {}
      : { addedAt: item.addedAt };
  const at = item?.location;
  if (item === undefined || at === null || at === undefined) return added;
  return {
    ...added,
    place: {
      id: placeId,
      name: item.name,
      primary_category: item.facets?.kind ?? "",
      categories: [],
      location: {
        coordinates: [at.longitude, at.latitude],
      },
    },
  };
}

/** Focus nowhere: `<body>`, or an element the last render took away. */
const focusLost = (): boolean => {
  const active = document.activeElement;
  return active === null || active === document.body || !active.isConnected;
};

/**
 * F-269 (FR-24): once a run of dialogs closes (`open` goes false) and the
 * dialog layer has let go of focus, put it back on `opener` if it fell to
 * `<body>`. The dialog's own return lands on its opener when that is still
 * there; this covers the dialog opened from inside another that has gone.
 * It waits out the close (an exit animation, Radix's deferred focus) for a
 * few frames, and never takes focus from wherever it has already landed.
 */
function useFocusBackAfter(
  open: boolean,
  opener: { readonly current: HTMLElement | null },
): void {
  const wasOpen = useRef(open);
  useEffect(() => {
    const closed = wasOpen.current && !open;
    wasOpen.current = open;
    if (!closed) return;
    let ticks = 0;
    let settled = 0;
    const timer = setInterval(() => {
      ticks += 1;
      const dialogGone =
        document.querySelector('[role="dialog"],[role="alertdialog"]') === null;
      if (dialogGone) {
        const target = opener.current;
        if (focusLost() && target?.isConnected)
          target.focus({ preventScroll: true });
        settled += 1;
      }
      if (settled >= 3 || ticks > 90) clearInterval(timer);
    }, 16);
    return () => clearInterval(timer);
  }, [open, opener]);
}

export function TierListViewPage({
  data,
  insightsData,
  cappedTotal = null,
  updatedAt = null,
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
  /** F-41: false for the server render and hydration, true after. */
  const mounted = useSyncExternalStore(
    noSubscribe,
    () => true,
    () => false,
  );
  const {
    addItemsToTierListAction,
    undoAction,
    redoAction,
    reorderBandAction,
    deleteTierListAction,
  } = useTierListActions();
  const [arranging, setArranging] = useState(false);
  const desktop = useMediaQuery(breakpointUp("md"));
  /** DESK-7: room for a column beside the rows; under it a pane lies over. */
  const roomy = useMediaQuery(breakpointUp("lg"));
  const isPlaceList = data.listType === "place";
  /**
   * The add surface is open. One state for every way in (the empty state's
   * two buttons, `?add=1`, A, the toolbar): on a desktop place list it is
   * Add places (DSB-74), anywhere else Add entry (F-88). It is derived, not
   * chosen when opening, because the media query reads false on the first
   * render, which is when `?add=1` opens it.
   */
  const [addOpen, setAddOpen] = useState(false);
  const placesOpen = desktop && isPlaceList && addOpen;
  const [placeQuery, setPlaceQuery] = useState("");
  /** What Add places handed on, ranked one at a time (PairwiseDialog). */
  const [pairs, setPairs] = useState<readonly AddEntryCandidate[]>([]);
  const [query, setQuery] = useState("");
  /** F-158: this device's units (Settings), for every distance shown here. */
  const [units] = useUnits();
  const inUnits = useMemo(
    () =>
      units === "km"
        ? undefined
        : (metres: number) => formatDistanceIn(metres, units),
    [units],
  );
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
  /**
   * H-29: the newest edit made on this page, until the refresh names it. The
   * bar's Undo steps this one, not whatever the refresh brings on top.
   */
  const ownSeq = useRef<number | null>(null);
  // biome-ignore lint/correctness/useExhaustiveDependencies: a new history is the trigger, not something the effect reads.
  useEffect(() => {
    ownSeq.current = null;
  }, [data.history]);

  const canArrange = data.isOwner;
  const isArranging = canArrange && arranging;
  /** FR-8: the newest seq when Edit order opened; null outside it. */
  const [sessionFloor, setSessionFloor] = useState<number | null>(null);
  /**
   * A step was refused because another device had edited the list. Its edit is
   * not this session's to undo, so the refresh that brings it in raises the
   * floor past it.
   */
  const changedElsewhere = useRef(false);
  useEffect(() => {
    if (!changedElsewhere.current) return;
    changedElsewhere.current = false;
    setSessionFloor(newestSeq(data.history ?? NO_HISTORY));
  }, [data.history]);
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

  /** LISTS-10: the section the add surface opens on, when a way in names one. */
  const [addFrom, setAddFrom] = useState<AddEntrySection | undefined>();
  const openAdd = useCallback(() => {
    setAddFrom(undefined);
    setAddError(null);
    setAddSession((session) => session + 1);
    setPlaceQuery("");
    setAddOpen(true);
  }, []);
  const openTasted = () => {
    openAdd();
    setAddFrom("TASTED");
  };
  // F-91 (DSB-74): what you have tasted, or been to, and not ranked here:
  // Add entry's own TASTED section. Read for Add places, and on an empty
  // list to know whether that way in has anything behind it (LISTS-10).
  const [suggested] = useQuery({
    query: TierListAddSuggestionsQuery,
    variables: { id: data.id, first: SUGGESTIONS_PAGE_SIZE },
    requestPolicy: "cache-and-network",
    pause: !(placesOpen || (data.isOwner && data.items.length === 0)),
  });
  const tasted = useMemo((): readonly AddEntryCandidate[] => {
    const list = unwrapResult(suggested.data?.tierList, "TierList");
    const nodes: SuggestionNode[] = list.ok
      ? list.data.addSuggestions.edges.map((edge) => edge.node)
      : [];
    const type = isValidListType(data.listType) ? data.listType : "place";
    return (
      suggestionSections(nodes, type).find(
        (section) => section.section === "TASTED",
      )?.rows ?? []
    );
  }, [data.listType, suggested.data]);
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
      const expectedSeq =
        expected ??
        (direction === "undo" ? ownSeq.current : null) ??
        (await seqToStep(direction));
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
        changedElsewhere.current = result.moved === true;
        refresh();
        return;
      }
      ownSeq.current = null;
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
  // and not behind a dialog (Add entry, Add places, the pairwise step), whose
  // own focus owns the keyboard (F-92): the list behind it is not what an
  // Undo there means.
  const pairing = pairs.length > 0;
  useEffect(() => {
    if (!isArranging || addOpen || pairing) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (!(event.metaKey || event.ctrlKey) || event.key.toLowerCase() !== "z")
        return;
      const target = event.target;
      if (
        target instanceof Element &&
        target.closest(
          "input, textarea, [contenteditable='true'], [role='dialog'], [role='alertdialog']",
        ) !== null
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
  }, [addOpen, history.canRedo, history.canUndo, isArranging, pairing, step]);

  const handleEdited = useCallback(
    (seq: number | null) => {
      // A move that moved nothing left nothing to undo.
      if (seq === null) return;
      ownSeq.current = seq;
      markEdited();
    },
    [markEdited],
  );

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
      handleEdited(result.editSeq);
      // The add's own edit, read back with it: the toast's Undo takes back
      // exactly that, or is not offered.
      const editSeq = result.editSeq;
      notify(message, {
        id: TIER_LIST_EDIT_TOAST,
        ...(editSeq === null ? {} : { undo: () => void step("undo", editSeq) }),
      });
      refresh();
    },
    [addItemsToTierListAction, data.id, handleEdited, refresh, step],
  );

  /**
   * F-89: takes back this page's own edits, named by `seq` (H-29), newest
   * first: all of them or none. Edits that are not in a row have another
   * device's between them, so the older could not follow the newer back, and
   * neither is tried. An edit made since is on top, and the first is refused.
   * One landing between the two undos themselves is the one way to half of
   * it, and is said. Null when all of them went, else why not.
   */
  const undoOwnEdits = useCallback(
    async (seqs: readonly number[]): Promise<string | null> => {
      if (steppingRef.current) return "Still undoing. Try again.";
      if (seqs.some((seq, i) => i > 0 && seq !== (seqs[i - 1] ?? 0) + 1)) {
        return SWAP_STAYS;
      }
      steppingRef.current = true;
      let taken = 0;
      try {
        for (const seq of [...seqs].reverse()) {
          const result = await undoAction(data.id, seq);
          if (!result.success) {
            if (taken > 0) {
              return "Only one of them moved back. The other stays where the swap put it.";
            }
            return result.moved === true ? SWAP_STAYS : result.error;
          }
          taken += 1;
          ownSeq.current = null;
          setHistory(result.history);
        }
      } finally {
        steppingRef.current = false;
        refresh();
      }
      return null;
    },
    [data.id, refresh, setHistory, undoAction],
  );

  const handleUndo = useCallback(
    (seq?: number) => void step("undo", seq),
    [step],
  );

  const isEmpty = data.items.length === 0;
  const noun = (count: number) => entryNoun(data.listType, count);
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
  /**
   * F-221: with location off, a place picked instead ("Pick a place
   * instead") stands in for where you are, until a real fix arrives.
   */
  const [pickedWhere, setPickedWhere] = useState<WherePicked | null>(null);
  const origin = geo.location ?? pickedWhere;
  // F-236: the footer's "distances from Hotel Lobby", not "from you".
  const originName = geo.location ? undefined : pickedWhere?.name;
  const [whereOpen, setWhereOpen] = useState(false);
  const [whereQuery, setWhereQuery] = useState("");
  const [wherePhrase, setWherePhrase] = useState("");
  useEffect(() => {
    const timer = setTimeout(() => setWherePhrase(whereQuery.trim()), 250);
    return () => clearTimeout(timer);
  }, [whereQuery]);
  const [whereFound] = useQuery({
    query: TierListWherePickQuery,
    variables: { query: wherePhrase, first: 8 },
    pause: !whereOpen || wherePhrase.length < 2,
  });
  const whereResults = useMemo((): WherePicked[] => {
    const result = unwrapResult(
      whereFound.data?.placeSearch,
      "PlaceSearchConnection",
    );
    if (!result.ok) return [];
    return result.data.edges.map(({ node }) => ({
      id: node.place.id,
      name: node.place.displayName ?? node.place.name,
      subtitle: [node.place.locality, node.place.countryCode]
        .filter((part): part is string => part !== null && part !== "")
        .join(", "),
      latitude: node.place.location.lat,
      longitude: node.place.location.lng,
    }));
  }, [whereFound.data]);
  const [locationHelpOpen, setLocationHelpOpen] = useState(false);
  const locationOff = geo.permission === "denied";
  const [locationAskOpen, setLocationAskOpen] = useState(false);
  /** What to do once a fix arrives: Near me turns Nearest on. */
  const [pendingNear, setPendingNear] = useState(false);
  useEffect(() => {
    if (origin === null || !pendingNear) return;
    setPendingNear(false);
    setOrder("near");
  }, [origin, pendingNear]);
  /**
   * F-269 (FR-24): what asked for your location (Near me, a Near me chip).
   * The ask can hand on to "Turn on location" or the where pick, whose own
   * opener (a button inside the ask) is gone by the time they close; focus
   * then comes back here rather than to `<body>`.
   */
  const locationOpener = useRef<HTMLElement | null>(null);
  /** Asks for your location: the phone's prompt behind the kit's ask. */
  const askForLocation = useCallback(
    (thenNear: boolean) => {
      if (thenNear) setPendingNear(true);
      if (geo.permission === "granted") {
        geo.request();
        return;
      }
      const active = document.activeElement;
      locationOpener.current =
        active instanceof HTMLElement && active !== document.body
          ? active
          : null;
      setLocationAskOpen(true);
    },
    [geo],
  );
  useFocusBackAfter(
    locationAskOpen || locationHelpOpen || whereOpen,
    locationOpener,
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
  /**
   * F-269 (FR-24): where focus goes after a control it sat on unmounts (an
   * applied chip removed, the empty state's Clear): a stable neighbour,
   * never `<body>`. Read once, after the render that took the control away.
   */
  const focusNext = useRef<(() => HTMLElement | null) | null>(null);
  useEffect(() => {
    const pick = focusNext.current;
    if (pick === null) return;
    focusNext.current = null;
    if (focusLost()) pick()?.focus({ preventScroll: true });
  });
  const filterButton = () =>
    document.querySelector<HTMLElement>("[data-filter-button]");
  /** The rows came back: the first one, else Filter. */
  const firstRowOrFilter = () =>
    document.querySelector<HTMLElement>('[data-slot="tier-board"] a[href]') ??
    filterButton();
  const clearFromEmpty = (clear: () => void) => () => {
    focusNext.current = firstRowOrFilter;
    clear();
  };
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
        nearRadiiFor(units).map((radius) => [
          radius,
          data.items.filter((item) => {
            const meters = distanceFrom(item, origin);
            return meters !== null && meters <= radius;
          }).length,
        ]),
      ) as Record<NearRadius, number>,
    [data.items, origin, units],
  );

  // ---------------------------------------------------------------------------
  // Search, pulled down from the top (LST-6, LST-35)
  // ---------------------------------------------------------------------------

  const pageRef = useRef<HTMLDivElement>(null);
  // F-94: the phone's pulled-down search. From md the page draws no such
  // field, and its capture-phase "/" swallowed the header search's key
  // (dead on the whole page, pane open or not): "/" is the header's there.
  const search = usePullToSearch(pageRef, !isEmpty && !desktop, query);
  const showSearch = !isEmpty && (search.open || query !== "");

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
  const canShare = data.privacy !== "PRIVATE" || data.isOwner;
  // LISTS-8: following a row's link hides this page with its state kept, so
  // the menu closes as the page goes. Closing it on the tap instead would
  // step history back under the navigation.
  useEffect(
    () => () => {
      setMenuOpen(false);
      setDeskMenuOpen(false);
    },
    [],
  );
  const canEditFromMenu = canArrange && !isEmpty && !isArranging;
  const moreAction = {
    label: moreLabel({
      order: canEditFromMenu,
      map: isPlaceList,
      share: canShare,
      details: data.isOwner,
    }),
    icon: More,
    onSelect: () => setMenuOpen(true),
  };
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
            {tasted.length > 0 && (
              <Button variant="outline" onClick={openTasted}>
                {isPlaceList
                  ? "Add from where you’ve been"
                  : "Add from what you’ve tasted"}
              </Button>
            )}
          </div>
        ) : undefined
      }
    />
  );

  const undoLabel =
    history.undo === null ? "Undo" : historyActionLabel("undo", history.undo);
  const redoLabel =
    history.redo === null ? "Redo" : historyActionLabel("redo", history.redo);

  /** LISTS-4, LISTS-7: whose list it is, and what they say about it. */
  const owner = data.owner ?? null;
  const description = data.description?.trim() ?? "";
  const about =
    owner === null && description === "" ? null : (
      <div data-slot="list-about" className="flex max-w-180 flex-col gap-1">
        {owner !== null && (
          <Link
            href={`/users/${owner.id}`}
            underline="none"
            className="t-body flex min-h-11 items-center gap-2 self-start text-ink"
          >
            <UserAvatar
              avatarUrl={owner.avatarUrl}
              displayName={owner.name}
              size="sm"
              aria-hidden
            />
            By {owner.name}
          </Link>
        )}
        {description !== "" && (
          <p className="t-body m-0 whitespace-pre-line break-words text-ink-2">
            {description}
          </p>
        )}
      </div>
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
      originName={originName}
      order={order}
      onClearSearch={clearFromEmpty(() => setQuery(""))}
      onClearFilters={clearFromEmpty(clearFilters)}
      onEdited={handleEdited}
      onUndo={handleUndo}
      onAdd={openAdd}
      // LISTS-14: this session's moves (FR-8), after their toast has gone.
      arrangeTools={
        <>
          <IconButton
            aria-label={undoLabel}
            disabled={!history.canUndo}
            onClick={() => void step("undo")}
          >
            <Undo />
          </IconButton>
          <IconButton
            aria-label={redoLabel}
            disabled={!history.canRedo}
            onClick={() => void step("redo")}
          >
            <Redo />
          </IconButton>
        </>
      }
      onDone={() => setArranging(false)}
    />
  );

  const chips = filterChips(filter, inUnits);

  /**
   * RSH-21: what is on, and how many it leaves, each chip removable. The
   * phone draws it above the board; the desktop under its toolbar (F-215,
   * V2-fid-26).
   */
  const appliedFilters = (className?: string) =>
    chips.length > 0 && (
      <fieldset
        data-slot="applied-filters"
        className={cn(
          "m-0 flex min-w-0 items-center gap-2 overflow-x-auto border-0 py-0.5",
          className,
        )}
      >
        <legend className="sr-only">Filters on</legend>
        <span className="t-cap tabular shrink-0 text-ink-2">
          {shownCount} of {data.items.length}
        </span>
        {chips.map((chip) => (
          <FilterChip
            key={`${chip.key}:${chip.value}`}
            selected
            aria-label={`Remove the filter ${chip.label}`}
            data-chip={`${chip.key}:${chip.value}`}
            onClick={(event) => {
              // F-269: focus goes to the next chip, else the one before,
              // else Filter; never `<body>`.
              const here = event.currentTarget;
              const chipsIn = (root: ParentNode | null): HTMLElement[] =>
                root === null
                  ? []
                  : Array.from(
                      root.querySelectorAll<HTMLElement>(
                        '[data-slot="applied-filters"] [data-chip]',
                      ),
                    );
              const all = chipsIn(
                here.closest('[data-slot="applied-filters"]'),
              );
              const at = all.indexOf(here);
              const neighbour = (all[at + 1] ?? all[at - 1])?.dataset.chip;
              focusNext.current = () =>
                chipsIn(document).find((el) => el.dataset.chip === neighbour) ??
                filterButton();
              setFilter((current) =>
                withoutChip(current, chip.key, chip.value),
              );
            }}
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
    );

  const locationAsk = (
    <PermissionRequest
      open={locationAskOpen}
      onOpenChange={(open) => {
        setLocationAskOpen(open);
        if (!open && origin === null) setPendingNear(false);
      }}
      kind="location"
      state={locationOff ? "off" : "ask"}
      // F-221: a web page cannot open the phone's Settings, so the quiet
      // button says how instead of pretending to.
      {...(locationOff ? { words: { quiet: "How to turn it on" } } : {})}
      onAction={() => {
        setLocationAskOpen(false);
        // F-221: off, "Pick a place instead" opens the where pick; Near me
        // (pendingNear) then measures from the place picked.
        if (locationOff) {
          setWhereQuery("");
          setWhereOpen(true);
          return;
        }
        geo.request();
      }}
      onQuiet={() => {
        setLocationAskOpen(false);
        setPendingNear(false);
        if (locationOff) {
          setLocationHelpOpen(true);
          return;
        }
        geo.dismiss();
      }}
    />
  );

  const wherePick = (
    <ResponsiveDialog
      open={whereOpen}
      onOpenChange={(open) => {
        setWhereOpen(open);
        if (!open && origin === null) setPendingNear(false);
      }}
      title="Pick a place"
      description="Distances on this list measure from it."
    >
      <div data-slot="where-pick" className="flex flex-col gap-3 pb-2">
        <Input
          type="search"
          aria-label="Search places"
          placeholder="Search places"
          value={whereQuery}
          onChange={(event) => setWhereQuery(event.target.value)}
        />
        {wherePhrase.length >= 2 &&
          !whereFound.fetching &&
          whereResults.length === 0 && (
            <p className="t-cap m-0 text-ink-2">No places match.</p>
          )}
        <ul className="m-0 flex list-none flex-col p-0">
          {whereResults.map((place) => (
            <li key={place.id}>
              <button
                type="button"
                className="flex min-h-11 w-full flex-col items-start justify-center rounded-md px-2 py-1.5 text-left hover:bg-raised focus-visible:outline-2 focus-visible:outline-ring"
                onClick={() => {
                  feedback("press");
                  setPickedWhere(place);
                  setWhereOpen(false);
                }}
              >
                <span className="t-body text-ink">{place.name}</span>
                {place.subtitle !== "" && (
                  <span className="t-cap text-ink-2">{place.subtitle}</span>
                )}
              </button>
            </li>
          ))}
        </ul>
      </div>
    </ResponsiveDialog>
  );

  const locationHelp = (
    <ResponsiveDialog
      open={locationHelpOpen}
      onOpenChange={setLocationHelpOpen}
      title="Turn on location"
    >
      <div data-slot="location-help" className="flex flex-col gap-4 pb-2">
        <ol className="m-0 flex list-none flex-col gap-3 p-0">
          {LOCATION_HELP_STEPS.map((stepText, index) => (
            <li key={stepText} className="flex items-center gap-3">
              <span
                aria-hidden
                className="t-head tabular flex size-8 shrink-0 items-center justify-center rounded-full bg-raised text-ink"
              >
                {index + 1}
              </span>
              <span className="t-body text-ink">{stepText}</span>
            </li>
          ))}
        </ol>
        <Button
          className="w-full"
          onClick={() => {
            feedback("primary");
            setLocationHelpOpen(false);
          }}
        >
          Done
        </Button>
      </div>
    </ResponsiveDialog>
  );

  // ---------------------------------------------------------------------------
  // Lists-desktop (from md): one page, no tabs (DSB-54 to DSB-69, J-48)
  // ---------------------------------------------------------------------------

  const navigate = useNavigate();
  const deskOn = desktop && !isEmpty;
  /** The rows as the board draws them: what J/K walks, Compare ranks. */
  const [rows, setRows] = useState<readonly RankedRow[]>([]);
  const selection = useListSelection<RankedRow>({
    items: rows,
    getId: (row) => row.item.id,
    enabled: deskOn && !isArranging,
    // The pane is the place pane; an item list goes to the item's page.
    onOpen: (row) => {
      if (!isPlaceList) navigate.push(row.item.href);
    },
    onOpenPage: (row) => navigate.push(row.item.href),
    // F-144 (FR-2): Enter opens the row's page, as the board draws; Space
    // opens the pane. The page lists these keys in its own group.
    enter: "page",
    keys: null,
  });
  const [picks, setPicks] = useState<readonly string[]>([]);
  const [compareOpen, setCompareOpen] = useState(false);
  const pickRow = useCallback((id: string) => {
    feedback("tick");
    setPicks((current) => {
      const next = current.includes(id)
        ? current.filter((other) => other !== id)
        : [...current, id].slice(-2);
      // Two picked: the Compare pane opens (Doors).
      setCompareOpen(next.length === 2);
      return next;
    });
  }, []);
  const selectRow = selection.select;
  const closeCompare = useCallback(() => {
    setCompareOpen(false);
    setPicks([]);
    // F-224: a ⌘-click leaves focus on its row's link. That row becomes the
    // selection, so its ring is the selection's and Space opens its pane.
    const focused =
      typeof document === "undefined"
        ? null
        : (document.activeElement?.closest<HTMLElement>(
            "[data-slot='tier-list-entry']",
          )?.id ?? null);
    if (focused !== null && focused !== "") selectRow(focused);
  }, [selectRow]);
  const [swapping, setSwapping] = useState(false);
  const [insightsHidden, setInsightsHidden] = useState(false);
  useEffect(() => setInsightsHidden(readInsightsHidden()), []);
  /** DESK-7: under `lg` Insights waits behind its button, then lies over. */
  const [insightsOver, setInsightsOver] = useState(false);
  const [deskSortOpen, setDeskSortOpen] = useState(false);
  const [deskMenuOpen, setDeskMenuOpen] = useState(false);
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const [placePhrase, setPlacePhrase] = useState("");
  useEffect(() => {
    const timer = setTimeout(() => setPlacePhrase(placeQuery.trim()), 250);
    return () => clearTimeout(timer);
  }, [placeQuery]);
  const narrowed = filters > 0 || query.trim() !== "";

  /** Every entry's rank on the whole list, for Compare (FR-26). */
  const bandMap = useMemo(() => bandMapOf(data.items), [data.items]);
  const compareEntry = (id: string | undefined) => {
    const item = data.items.find((entry) => entry.id === id);
    const rank = id === undefined ? null : rankOf(bandMap, id);
    return item === undefined || rank === null ? null : { item, rank };
  };
  const compareA = compareEntry(picks[0]);
  const compareB = compareEntry(picks[1]);
  // Q-45: Swap them is the owner's, on the list's own order, unfiltered.
  const canSwap = data.isOwner && order === "rank" && !narrowed;
  const swap = useCallback(async () => {
    const [aId, bId] = picks;
    if (!data.isOwner || aId === undefined || bId === undefined) return;
    const calls = swapCalls(bandMap, aId, bId);
    if (calls === null) return;
    setSwapping(true);
    let failed: string | null = null;
    const seqs: number[] = [];
    // The API moves one entry per call (RESILIENCE-21), so a swap is two calls
    // and two edits, unless the two are neighbours.
    // The swap is one unit all the same (F-89): a half-done swap is taken
    // back, and its Undo takes back both.
    for (const call of calls) {
      const result = await reorderBandAction(call, data.id);
      if (!result.success) {
        failed = result.error ?? "Couldn’t swap them just now.";
        break;
      }
      if (result.editSeq != null) {
        seqs.push(result.editSeq);
        handleEdited(result.editSeq);
      }
    }
    if (failed !== null) {
      const undone = (await undoOwnEdits(seqs)) === null;
      setSwapping(false);
      notify(
        undone
          ? `${failed} Nothing moved.`
          : `${failed} One of them moved; Undo takes it back.`,
        { tone: "error", id: TIER_LIST_EDIT_TOAST },
      );
      refresh();
      return;
    }
    setSwapping(false);
    closeCompare();
    notify("Swapped", {
      id: TIER_LIST_EDIT_TOAST,
      ...(seqs.length === 0
        ? {}
        : {
            undo: () =>
              void undoOwnEdits(seqs).then((refused) => {
                notify(refused ?? "Swap undone", {
                  id: TIER_LIST_EDIT_TOAST,
                  ...(refused === null ? {} : { tone: "error" as const }),
                });
              }),
          }),
    });
    refresh();
  }, [
    bandMap,
    closeCompare,
    data.id,
    data.isOwner,
    handleEdited,
    picks,
    refresh,
    reorderBandAction,
    undoOwnEdits,
  ]);

  const confirmDelete = useCallback(async () => {
    if (!data.isOwner) return;
    setDeleting(true);
    setDeleteError(null);
    const result = await deleteTierListAction(data.id);
    setDeleting(false);
    if (!result.success) {
      setDeleteError(result.error ?? "Couldn’t delete it just now.");
      return;
    }
    setDeleteOpen(false);
    // F-90: off to Lists, replacing the deleted list's URL (Back must not
    // lead to it), and say so. Close first, then leave once the confirm's
    // own Back has landed: a navigation in the same tick is undone by that
    // Back and the page stays (as RecipeDetails, F-45). No refresh of this
    // route: it is the list just deleted.
    notify(`Deleted ${data.name}`, { id: TIER_LIST_EDIT_TOAST });
    afterHistorySettles(() =>
      navigate.replace("/tier-lists", { kind: "back" }),
    );
  }, [data.id, data.isOwner, data.name, deleteTierListAction, navigate]);

  // Add a place (DSB-74, Q-47): near you and not on this list, or a search.
  const point =
    origin === null ? null : { lat: origin.latitude, lng: origin.longitude };
  const [nearby] = useQuery({
    query: HomeNearbyPlacesQuery,
    variables: {
      location: point ?? { lat: 0, lng: 0 },
      categories: null,
      // DESK-12: 20 is the most the API gives; it refuses more.
      limit: 20,
      first: 20,
    },
    pause: !placesOpen || point === null,
  });
  const [found] = useQuery({
    query: TierListPlacePickerQuery,
    variables: { query: placePhrase, first: 20, filterCategories: null },
    pause: !placesOpen || placePhrase === "",
  });
  const placeSections = useMemo((): AddPlaceSection[] => {
    const edges = nearby.data?.me?.nearbyPlaces.edges ?? [];
    const visited = { title: "Visited, not ranked", candidates: tasted };
    if (addFrom === "TASTED") return [visited];
    return [
      visited,
      {
        title: "Near you · not on this list",
        candidates: edges.map(({ node }) => ({
          id: node.place.id,
          entityType: "place" as const,
          name: node.place.name,
          subtitle: [
            placeEntrySubtitle({
              primaryCategory: node.place.primaryCategory,
              locality: null,
              countryCode: null,
            }),
            distanceWords(node.distanceMeters),
          ]
            .filter((part) => part !== "")
            .join(" · "),
          myScore: null,
          photoUrl: firstPhotoOf(node.place.photos),
        })),
      },
    ];
  }, [addFrom, nearby.data, tasted]);
  const placeResults = useMemo((): AddEntryCandidate[] | null => {
    if (placePhrase === "") return null;
    const result = unwrapResult(
      found.data?.placeSearch,
      "PlaceSearchConnection",
    );
    if (!result.ok) return null;
    return result.data.edges.map((edge) => ({
      id: edge.node.id,
      entityType: "place" as const,
      name: edge.node.place.displayName ?? edge.node.place.name,
      subtitle: placeEntrySubtitle(edge.node.place),
      myScore: edge.node.place.myInteraction?.rating ?? null,
      photoUrl: firstPhotoOf(edge.node.place.photos),
    }));
  }, [found.data, placePhrase]);
  // Add places looks for your position when it opens, if you already let
  // it (no prompt from a tap on Add), once per open.
  const placesAskedRef = useRef(false);
  useEffect(() => {
    if (!placesOpen) {
      placesAskedRef.current = false;
      return;
    }
    if (placesAskedRef.current) return;
    placesAskedRef.current = true;
    if (origin === null && geo.permission === "granted") geo.request();
  }, [geo, origin, placesOpen]);

  const canEditOrder = data.isOwner && !narrowed;
  const enterEditOrder = () => {
    if (!canEditOrder) return;
    feedback("press");
    closeCompare();
    selection.closePane();
    startEditOrder();
  };

  // The page's keys (Lists-desktop `keys`); each says false on a phone.
  usePageKeys(
    deskOn ? (isArranging ? IN_EDIT_ORDER_KEYS : ON_THIS_LIST_KEYS) : null,
  );
  const reading = deskOn && !isArranging;
  // An empty list has no toolbar to bring Insights back from, so it stays.
  const insightsOn = roomy ? isEmpty || !insightsHidden : insightsOver;
  const insightsShown =
    insightsOn &&
    !filterOpen &&
    !compareOpen &&
    !(isPlaceList && selection.paneOpen);
  const showInsights = (show: boolean) => {
    if (roomy) {
      setInsightsHidden(!show);
      keepInsightsHidden(!show);
    } else setInsightsOver(show);
    if (!show) return;
    // They share one column: Insights takes it from whatever is there.
    setFilterOpen(false);
    selection.closePane();
    if (compareOpen) closeCompare();
  };
  useAppKey(" ", () => {
    if (!reading) return false;
    selection.openPane();
    return true;
  });
  /**
   * DESK-10, DESK-11: a jump to a band selects its first row and takes focus
   * there, so J and K go on from it. Focus inside an open pane stays.
   */
  const goToRow = (id: string) => {
    selection.select(id);
    const row = document.getElementById(id);
    const inPane = document.activeElement?.closest(
      "[data-slot='list-place-pane'],[data-slot='compare-pane']",
    );
    if (row !== null && !inPane)
      rowFocusTarget(row).focus({ preventScroll: true });
  };
  const stepBand = (direction: 1 | -1) => {
    if (!reading || rows.length === 0) return false;
    const at = rows.findIndex((row) => row.item.id === selection.selectedId);
    const band = at < 0 ? null : (rows[at]?.item.band ?? null);
    const target =
      direction === 1
        ? rows.find((row, i) => i > at && row.item.band !== band)
        : rows
            .slice(0, Math.max(at, 0))
            .reverse()
            .find((row) => row.item.band !== band);
    if (target === undefined) return true;
    // To the first row of that band.
    const first = rows.find((row) => row.item.band === target.item.band);
    const id = first?.item.id ?? target.item.id;
    document.getElementById(id)?.scrollIntoView?.({ block: "start" });
    goToRow(id);
    return true;
  };
  useAppKey("[", () => stepBand(-1));
  useAppKey("]", () => stepBand(1));
  useAppKey("s", () => {
    if (!reading) return false;
    setDeskSortOpen(true);
    return true;
  });
  useAppKey("x", () => {
    if (!reading) return false;
    setFilterOpen((open) => !open);
    return true;
  });
  useAppKey("i", () => {
    if (!reading) return false;
    showInsights(!insightsShown);
    return true;
  });
  useAppKey("e", () => {
    if (!reading || !canEditOrder) return false;
    enterEditOrder();
    return true;
  });
  useAppKey("a", () => {
    if (!desktop || !data.isOwner) return false;
    openAdd();
    return true;
  });
  useAppKey("c", () => {
    if (!reading || picks.length !== 2) return false;
    setCompareOpen(true);
    return true;
  });
  const deskPicks = useMemo(() => new Set(picks), [picks]);

  if (desktop) {
    const paneRow =
      selection.paneOpen && isPlaceList && !isArranging
        ? selection.selected
        : undefined;
    const paneEntry =
      paneRow === undefined ? null : entryOfHref(paneRow.item.href);
    const paneIndex =
      paneRow === undefined
        ? -1
        : rows.findIndex((row) => row.item.id === paneRow.item.id);
    const addLabel = `Add a ${noun(1)}`;
    const compareShown =
      deskOn && compareOpen && compareA !== null && compareB !== null;
    const placeShown = paneRow !== undefined && paneEntry?.kind === "place";
    let side: ReactNode = null;
    if (compareShown && compareA !== null && compareB !== null) {
      side = (
        <ComparePane
          a={compareA}
          b={compareB}
          listType={data.listType}
          onClose={closeCompare}
          {...(canSwap ? { onSwap: () => void swap() } : {})}
          swapping={swapping}
          className="sticky top-0 max-h-[calc(100dvh-76px)] self-start"
        />
      );
    } else if (placeShown && paneEntry !== null) {
      side = (
        <div
          data-slot="list-place-pane"
          className="sticky top-0 h-[calc(100dvh-76px)] w-110 shrink-0 self-start"
        >
          <div className="relative h-full">
            <MapPlacePane
              placeId={paneEntry.id}
              {...withPanePlace(paneRow?.item, paneEntry.id)}
              fromListId={data.id}
              position={{ index: paneIndex + 1, total: rows.length }}
              sortLabel={ORDER_LABELS[order]}
              {...(paneIndex > 0 ? { onPrevious: selection.previous } : {})}
              {...(paneIndex < rows.length - 1
                ? { onNext: selection.next }
                : {})}
              onClose={selection.closePane}
              className="border-r-0 border-l shadow-none"
            />
          </div>
        </div>
      );
    } else if (filterOpen && !isEmpty) {
      side = (
        <ListFilterPanel
          items={data.items}
          listType={data.listType}
          filter={filter}
          onFilterChange={setFilter}
          origin={origin}
          onNeedLocation={() => askForLocation(false)}
          onClose={() => setFilterOpen(false)}
          className="sticky top-4 w-90 shrink-0 self-start"
        />
      );
    } else if (insightsOn) {
      side = (
        <ListInsightsColumn
          panel={{
            insights: insightsData,
            grounded: { tierListId: data.id, isOwner: data.isOwner },
            noun: noun(2),
            entries: data.items,
            // F-216 (V2-fid-27, Q-44): the page keeps one solid Add, in the
            // toolbar or the empty list's centre, so the column draws none.
            add: null,
            onShowBand: (band) =>
              setFilter({ ...NO_FILTER, picked: { band: [String(band)] } }),
          }}
          {...(isEmpty ? {} : { onHide: () => showInsights(false) })}
          className="sticky top-4 w-90 shrink-0 self-start"
        />
      );
    }
    const editReason = narrowed ? "Clear filters to edit the order" : null;
    const deskHead = (
      <>
        {isArranging ? (
          <div className="flex flex-col gap-3">
            <div
              role="toolbar"
              aria-label="Edit order"
              className="flex flex-wrap items-center gap-2 border-rule border-b pb-3"
            >
              <Button
                variant="outline"
                className={TOOL}
                aria-label={undoLabel}
                aria-keyshortcuts="Meta+Z"
                disabled={!history.canUndo}
                onClick={() => void step("undo")}
              >
                <Undo aria-hidden strokeWidth={ICON_STROKE} />
                Undo
              </Button>
              <Button
                variant="outline"
                className={TOOL}
                aria-label={redoLabel}
                aria-keyshortcuts="Shift+Meta+Z"
                disabled={!history.canRedo}
                onClick={() => void step("redo")}
              >
                <Redo aria-hidden strokeWidth={ICON_STROKE} />
                Redo
              </Button>
              <span className="flex-1" />
              <Button
                variant="outline"
                className={TOOL}
                aria-keyshortcuts="A"
                onClick={openAdd}
              >
                <Add aria-hidden strokeWidth={ICON_STROKE} />
                {addLabel}
              </Button>
              <Button
                className={TOOL}
                aria-keyshortcuts="Escape"
                onClick={() => setArranging(false)}
              >
                Done
              </Button>
            </div>
            <p
              data-slot="edit-keys"
              className="t-cap m-0 flex flex-wrap items-center gap-x-5 gap-y-2 border-rule border-b pb-3 text-ink-2"
            >
              <KeyHint keys={["J", "K"]} does="Pick next, previous" />
              <KeyHint keys={["Alt", "↑", "↓"]} does="Move" />
              <KeyHint keys={["5", "–", "1"]} does="Band" />
              <KeyHint keys={["Delete"]} does="Remove" />
              <KeyHint keys={["⌘", "Z"]} does="Undo" />
            </p>
          </div>
        ) : (
          !isEmpty && (
            <div
              role="toolbar"
              aria-label="List actions"
              className="flex flex-wrap items-center gap-2 border-rule border-b pb-3"
            >
              {picks.length > 0 ? (
                // F-214 (V2-fid-25): with rows picked the tools give way to
                // the pick itself, "2 selected" and Clear, as the board draws.
                <>
                  <span
                    role="status"
                    className="t-head tabular px-1 text-ink"
                    data-slot="picked-count"
                  >
                    {picks.length} selected
                  </span>
                  <Button
                    variant="outline"
                    className={TOOL}
                    aria-keyshortcuts="Escape"
                    onClick={() => {
                      feedback("press");
                      closeCompare();
                    }}
                  >
                    Clear
                  </Button>
                </>
              ) : (
                <>
                  <ListSortPopover
                    value={order}
                    onValueChange={(next) => {
                      if (next === "near" && origin === null) {
                        askForLocation(true);
                        return;
                      }
                      setOrder(next);
                    }}
                    unavailable={ALL_ORDERS.filter(
                      (value) => !ordersFor(data.listType).includes(value),
                    )}
                    open={deskSortOpen}
                    onOpenChange={setDeskSortOpen}
                  />
                  <Button
                    variant="outline"
                    className={cn(TOOL, filterOpen && "border-ink bg-sel")}
                    aria-pressed={filterOpen}
                    aria-keyshortcuts="X"
                    data-filter-button=""
                    onClick={() => setFilterOpen((open) => !open)}
                  >
                    <Filter aria-hidden strokeWidth={ICON_STROKE} />
                    {filters > 0 ? `Filter · ${filters}` : "Filter"}
                  </Button>
                  {isPlaceList && (
                    <Button
                      variant="outline"
                      className={cn(
                        TOOL,
                        order === "near" && "border-ink bg-sel",
                      )}
                      aria-pressed={order === "near"}
                      onClick={toggleNear}
                    >
                      <MyLocation aria-hidden strokeWidth={ICON_STROKE} />
                      Near me
                    </Button>
                  )}
                  {/* DESK-18: the way back from Insights' own Hide. */}
                  <Button
                    variant="outline"
                    className={cn(TOOL, insightsShown && "border-ink bg-sel")}
                    aria-pressed={insightsShown}
                    aria-keyshortcuts="I"
                    onClick={() => {
                      feedback("press");
                      showInsights(!insightsShown);
                    }}
                  >
                    Insights
                  </Button>
                </>
              )}
              {data.isOwner && (
                // At 1280 the pair wraps to its own line, still on the right.
                <div className="ml-auto flex items-center gap-2">
                  <Button
                    variant="outline"
                    className={cn(
                      TOOL,
                      editReason !== null &&
                        "cursor-not-allowed border-transparent bg-raised text-ink-3",
                    )}
                    aria-disabled={editReason !== null}
                    aria-describedby={
                      editReason === null ? undefined : "edit-order-why"
                    }
                    aria-keyshortcuts="E"
                    onClick={enterEditOrder}
                  >
                    Edit order
                  </Button>
                  {/* Q-44: the page keeps one solid. The place pane has its
                      own, so Add steps down beside it; Compare has none, so
                      Add stays the solid there (F-105). */}
                  <Button
                    variant={placeShown ? "outline" : "default"}
                    className={TOOL}
                    aria-keyshortcuts="A"
                    onClick={openAdd}
                  >
                    <Add aria-hidden strokeWidth={ICON_STROKE} />
                    {addLabel}
                  </Button>
                </div>
              )}
            </div>
          )
        )}
        {editReason !== null && data.isOwner && !isArranging && (
          <p
            id="edit-order-why"
            className="t-cap m-0 -mt-2 text-right text-ink-3"
          >
            {editReason}
          </p>
        )}
        {!isArranging && appliedFilters()}
        {cappedTotal !== null && (
          <p role="note" className="t-cap m-0 text-ink-2">
            Showing the first {thousands(LIST_ENTRY_CAP)} of{" "}
            {thousands(cappedTotal)} {noun(cappedTotal)}. The band index and the
            filter count these.
          </p>
        )}
      </>
    );
    const deskBoard = isEmpty ? (
      emptyState
    ) : (
      <TierListView
        tierListId={data.id}
        items={data.items}
        isOwner={data.isOwner}
        listName={data.name}
        listType={data.listType}
        arranging={isArranging}
        query={query}
        filter={filter}
        origin={origin}
        originName={originName}
        order={order}
        onClearSearch={clearFromEmpty(() => setQuery(""))}
        onClearFilters={clearFromEmpty(clearFilters)}
        onEdited={handleEdited}
        onUndo={handleUndo}
        onAdd={openAdd}
        onDone={() => setArranging(false)}
        desktop={{
          head: deskHead,
          // DSB-65 `filter-none`: with the panel open, its own no-match
          // state stands where the rows were, the band index beside it.
          ...(filterOpen && narrowed
            ? {
                noMatch: (
                  <ListFilterNoMatch
                    noun={noun(2)}
                    onClearFilters={clearFromEmpty(clearFilters)}
                  />
                ),
              }
            : {}),
          rowProps: selection.rowProps,
          picks: deskPicks,
          onPickRow: pickRow,
          onRows: setRows,
          onJump: goToRow,
          wide: side === null || !roomy,
        }}
      />
    );

    return (
      <div className="flex min-h-full w-full flex-col gap-4">
        <DesktopHeaderContent
          back={
            <IconButton asChild aria-label="Back to Lists">
              <Link href="/tier-lists" underline="none">
                <ChevronLeft aria-hidden strokeWidth={ICON_STROKE} />
              </Link>
            </IconButton>
          }
          title={data.name}
          meta={[
            privacyWord,
            data.itemCount > 0
              ? `${data.itemCount} ${noun(data.itemCount)}`
              : null,
            updatedWords(
              [insightsData.contentUpdatedAt, updatedAt],
              undefined,
              mounted,
            ),
          ]
            .filter((part) => part !== null)
            .join(" · ")}
          actions={
            <>
              {canShare && (
                <Button variant="outline" onClick={() => setShareOpen(true)}>
                  <ShareOut aria-hidden strokeWidth={ICON_STROKE} />
                  Share
                </Button>
              )}
              <ListMenu
                mapHref={
                  isPlaceList
                    ? `/map?list=${encodeURIComponent(data.id)}`
                    : null
                }
                isOwner={data.isOwner}
                onDetails={() => setDetailsOpen(true)}
                onDelete={() => {
                  setDeleteError(null);
                  setDeleteOpen(true);
                }}
                open={deskMenuOpen}
                onOpenChange={setDeskMenuOpen}
              />
            </>
          }
          // F-148 (F-95): the header field is this list's own search.
          search={{ placeholder: "Search this list", onQuery: setQuery, query }}
        />
        {about}
        <div
          className={cn(
            "relative flex items-start gap-6",
            !roomy && side !== null && "min-h-[calc(100dvh-76px)]",
          )}
        >
          <div className="flex min-w-0 flex-1 flex-col gap-4">
            {isEmpty && (
              <div className="flex lg:ml-48 max-w-180 flex-col gap-4">
                {deskHead}
              </div>
            )}
            {deskBoard}
          </div>
          {roomy || side === null ? (
            side
          ) : (
            <div
              data-slot="list-side-over"
              className={cn(
                "absolute top-0 -right-4 z-20 min-h-full bg-background shadow-dlg",
                !compareShown && !placeShown && "border-edge border-l px-4",
              )}
            >
              {side}
            </div>
          )}
        </div>
        {locationAsk}
        {wherePick}
        {locationHelp}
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
          <>
            <ListDetailsSheet
              open={detailsOpen}
              onOpenChange={setDetailsOpen}
              tierList={data}
              viewerId={data.createdById}
            />
            <ConfirmSheet
              open={deleteOpen}
              onOpenChange={(next) => {
                if (!deleting) setDeleteOpen(next);
              }}
              title="Delete this list?"
              description={`${data.name} and its ${noun(data.itemCount)} go. The drinks and places stay.`}
              confirmLabel="Delete"
              onConfirm={() => void confirmDelete()}
              pending={deleting}
            >
              {deleteError !== null && (
                <p role="alert" className="t-cap m-0 text-danger">
                  {deleteError}
                </p>
              )}
            </ConfirmSheet>
            {isPlaceList ? (
              <>
                <AddPlacesDialog
                  open={placesOpen}
                  onClose={() => setAddOpen(false)}
                  sections={placeSections}
                  onList={onList}
                  query={placeQuery}
                  onQueryChange={setPlaceQuery}
                  results={placeResults}
                  loading={
                    nearby.fetching || found.fetching || suggested.fetching
                  }
                  error={
                    found.error === undefined
                      ? null
                      : "Couldn’t search just now."
                  }
                  onConfirm={(chosen) => {
                    setAddOpen(false);
                    setPairs(chosen);
                  }}
                />
                <PairwiseDialog
                  open={pairs.length > 0}
                  onClose={() => {
                    setPairs([]);
                    markEdited();
                    refresh();
                  }}
                  tierListId={data.id}
                  candidates={pairs}
                />
              </>
            ) : (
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
                {...(addFrom === undefined ? {} : { startAt: addFrom })}
                onList={onList}
                tierListId={data.id}
              />
            )}
          </>
        )}
      </div>
    );
  }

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
          (H5-32/H5-64), with the title beside it (FI3-20a): the title is the
          page's h1 (and the morph target). */}
      <AppBar
        parent="/tier-lists"
        backLabel="Back to Lists"
        // RESILIENCE-32: Back and ⋯ stay level with a long title's first line.
        className="[&>div:first-child]:items-start"
        title={
          <div className="flex min-w-0 flex-col gap-1 pt-1.5">
            {/* B05: the target of TierListCard's title morph (H-7). F-49:
                AppBar's own title style (t-screen), as every pushed page;
                it wraps, to two lines at most (RESILIENCE-32). */}
            <MorphTitle>
              <h1
                ref={titleRef}
                className="t-screen m-0 line-clamp-2 min-w-0 break-words text-ink"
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
      {about}

      {showSearch && (
        <div ref={search.fieldRef} className="relative">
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
            ref={search.inputRef}
            onChange={(event) => setQuery(event.target.value)}
            onBlur={search.onBlur}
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
          {!isArranging && appliedFilters("-mx-4 px-4")}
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
            data-filter-button=""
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
          <h2 className="t-title m-0 mb-2 line-clamp-2 font-light break-words text-ink">
            {data.name}
          </h2>
          {/* LISTS-13: Arrange's sheet has it too (LST-26). */}
          {canEditFromMenu && (
            <button
              type="button"
              className={SHEET_ROW}
              onClick={() => {
                feedback("press");
                setMenuOpen(false);
                // From Insights it also writes `?tab=`, which must land on
                // the page's own history entry.
                afterHistorySettles(startEditOrder);
              }}
            >
              <Arrange
                aria-hidden
                strokeWidth={ICON_STROKE}
                className="size-6 text-ink-2"
              />
              <span className="t-body flex min-h-14 flex-1 items-center">
                Edit order
              </span>
            </button>
          )}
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
              <span
                className={cn(
                  "t-body flex min-h-14 flex-1 items-center",
                  canEditFromMenu && "border-line border-t",
                )}
              >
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
                  Name, description, who sees it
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
          // F-220 (V2-fid-30): the sheet ends in the board's solid commit,
          // "Show n places", picked or not; it says what closing shows.
          <Button
            className="w-full"
            onClick={() => {
              feedback("primary");
              setFilterOpen(false);
            }}
          >
            {`Show ${shownCount} ${noun(shownCount)}`}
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
                  {nearRadiiFor(units).map((radius) => (
                    <FilterChip
                      key={radius}
                      selected={filter.near === radius}
                      count={nearCounts[radius]}
                      aria-label={`${nearLabel(radius, inUnits)}, ${nearCounts[radius]} ${noun(nearCounts[radius])}${filter.near === radius ? ", on" : ""}`}
                      onClick={() =>
                        setFilter((current) => ({
                          ...current,
                          near: current.near === radius ? null : radius,
                        }))
                      }
                    >
                      {nearLabel(radius, inUnits)}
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

      {locationAsk}
      {wherePick}
      {locationHelp}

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
        {...(addFrom === undefined ? {} : { startAt: addFrom })}
        onList={onList}
        tierListId={data.id}
      />
    </div>
  );
}
