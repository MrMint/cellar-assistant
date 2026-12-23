"use client";

import { useSearchParams } from "next/navigation";
import {
  type RefObject,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { EmptyState } from "@/components/app/EmptyState";
import {
  ChevronLeft,
  ErrorIcon,
  ICON_STROKE,
  Place as PlaceGlyph,
} from "@/components/app/icons";
import { Link } from "@/components/app/Link";
import { notify } from "@/components/app/notify";
import {
  type KeyGroup,
  useAppKey,
  usePageKeys,
} from "@/components/app/overlays/app-keys";
import { useListSelection } from "@/components/app/overlays/list-selection";
import { OfflineStrip } from "@/components/app/overlays/OfflineStrip";
import { pressFeedback } from "@/components/app/overlays/press";
import { PlaceRow } from "@/components/app/parts/PlaceRow";
import { SegmentedControl } from "@/components/app/SegmentedControl";
import { restoreWhenTall } from "@/components/app/scroll-restore";
import { useNavigate } from "@/components/app/useNavigate";
import { useUpClick } from "@/components/shell/DesktopBack";
import { useConnectionLost } from "@/components/shell/ShellMessage";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Skeleton } from "@/components/ui/skeleton";
import { useUnits } from "@/components/user/units";
import { feedback } from "@/lib/feedback";
import { cn } from "@/lib/utils";
import {
  inViewCountText,
  inViewRestWords,
  offlineRestWords,
} from "../core/in-view-count";
import { MapOfflineEmpty } from "../core/MapOfflineEmpty";
import { MapOptions } from "../core/MapOptions";
import { ListNameFailed, RetryListName } from "../core/MapPlaces";
import { MapSearchRow } from "../core/MapSearchRow";
import {
  googleMapsSearchHref,
  placeMeta,
  placeRowLabel,
  searchViewGroups,
} from "../core/map-places";
import type { OwnPoint } from "../core/own-places";
import { BandFilters, PlaceFilters } from "../core/PlaceFilters";
import { NoneInView, SearchNone, useEndReached } from "../core/PlaceList";
import { placeGlyph } from "../core/place-glyph";
import { placePageHref } from "../hooks/map-url";
import type { MapList } from "../hooks/useMapList";
import type { MapTheme } from "../maplibre/palette";
import { readDeskReturn, writeDeskReturn } from "../state/map-return";
import type { PlaceResult, UserLocation } from "../types";
import { keepPlaces, keptPlaces } from "./kept-places";
import { MapSortPopover } from "./MapSortPopover";
import {
  type MapDesk,
  type MapView,
  refusePick,
  sortFor,
  sortMapRows,
  useMapDesk,
} from "./map-desk";
import { PickBar } from "./PickBar";
import { PlaceTable } from "./PlaceTable";

export type MapPanelProps = {
  list: MapList;
  origin: UserLocation | null;
  theme: MapTheme;
  onThemeChange: (theme: MapTheme) => void;
  /** Open `list.places[index]` in the pane (the renderer flies to it). */
  onOpen: (index: number) => void;
  onAddPlace: () => void;
  /** FRESH-15: take the map to some of your places. */
  onShowPoints?: (points: readonly OwnPoint[]) => void;
  /** The place the pane is open on, else null. */
  selectedId?: string | null;
};

/** The panel's own keys, listed in the keys dialog ("On Map"). */
export const MAP_PANEL_KEYS: KeyGroup = {
  title: "On Map",
  rows: [
    { keys: "T", does: "List or table" },
    { keys: "S", does: "Sort" },
    { keys: "X", does: "Pick for a plan (⌘-click too)" },
    // R-487: the renderer handles zoom and L; A is below.
    { keys: "+ −", does: "Zoom in, out" },
    { keys: "L", does: "Go to my location" },
    { keys: "A", does: "Add a place here" },
  ],
};

const VIEWS = [
  { value: "list", label: "List" },
  { value: "table", label: "Table" },
] as const satisfies readonly { value: MapView; label: string }[];

/**
 * F-180: the longest the opening flight to your places may leave the list
 * empty before an empty view is believed (the flight is 600 ms; its answer
 * follows).
 */
const OPENING_MS = 4000;

/** Where an empty list's Add a place goes (Q-98): the list's add sheet. */
const listAddHref = (listId: string) => `/tier-lists/${listId}?add=1`;

/**
 * The desktop map's left panel (J-50, Map-desktop `places`; DSB-2): 400
 * wide, 760 in the table (DSB-23). Its head is "Map" with List / Table and
 * Map options, the search ("/"), the kind chips (Mine, Coffee, Food, Bar,
 * Beer, Wine), then "In view N" and the sort (DSB-13). On a list's map
 * (`/map?list=`, DSB-21) the head is the list's instead: back, its name,
 * who sees it and how many, its band chips, "In view N of M" by rank.
 *
 * The rows are the shared list selection (MC-sel, L2): J and K move, Enter
 * opens the pane, O the page, Esc closes the pane, then the picks, then the
 * selection. A row's hover lights its pin, and X or ⌘-click picks it for a
 * plan (DSB-24), through `map-desk`, which mapb's pins share.
 */
export function MapPanel({
  list,
  origin,
  theme,
  onThemeChange,
  onOpen,
  onAddPlace,
  onShowPoints,
  selectedId = null,
}: MapPanelProps) {
  const [units] = useUnits();
  const desk = useMapDesk();
  const navigate = useNavigate();
  const listMap = list.bar !== null;
  const listHref = `/tier-lists/${list.bar?.id ?? ""}`;
  const toList = useUpClick(listHref);
  const searching = list.query !== "";
  const table = desk.view === "table" && !listMap;

  // A list's map reads by rank, as its list does (DSB-21).
  const { setSort } = desk;
  useEffect(() => {
    if (listMap) setSort("rank");
  }, [listMap, setSort]);

  // F-117: Nearest without a position reads by name, and the sort says so.
  const sort = sortFor(desk.sort, origin !== null);
  const sorted = useMemo(
    () =>
      searching
        ? list.places
        : sortMapRows(list.places, sort, origin, list.ranks),
    [searching, list.places, sort, origin, list.ranks],
  );
  // F-188: offline, the last places stay listed under the offline line
  // (the board's `offline`: "the list and map come from cache"), never
  // "In view 0" and the empty state. F-278: they outlive the panel (Home and
  // back can mount it again), and offline they stand in for whatever the
  // cache answers, which for the fresh mount's narrow first view is a place
  // or two.
  const offline = useConnectionLost();
  const keptKey = list.listId ?? "";
  if (!offline && !searching) keepPlaces(keptKey, sorted, list.inView);
  const { places: kept, count: keptCount } = keptPlaces(keptKey);
  const fromCache = offline && !searching && kept.length > 0;
  const rows: readonly PlaceResult[] = fromCache ? kept : sorted;
  // F-180: until the map has opened on its first view, nothing about this
  // view has answered: that is loading, never "No places in view". The map
  // opens on a default view, then, once your places are known, flies to
  // them (the renderer's O-6 fit); an empty answer for the default view or
  // mid-flight is not this view's (measured: "In view 0" for ~300 ms at
  // 1 s, then 25 rows). Opened: a view and your places known, and then
  // rows, or no places of yours to fly to, or OPENING_MS without rows (a
  // view of yours that really is empty still says so).
  const ready = list.bounds !== null && list.own.loaded;
  const ownCount = list.own.points.length;
  const [opened, setOpened] = useState(false);
  const anyRows = sorted.length > 0;
  useEffect(() => {
    if (opened || !ready) return;
    if (ownCount === 0 || anyRows) {
      setOpened(true);
      return;
    }
    const timer = window.setTimeout(() => setOpened(true), OPENING_MS);
    return () => window.clearTimeout(timer);
  }, [opened, ready, ownCount, anyRows]);
  // F-249 (FR-23): offline with nothing kept is the offline empty state, not
  // a skeleton: from a cold load nothing will answer until you are back.
  const loading =
    !fromCache &&
    !offline &&
    (list.loading ||
      (!searching && !opened && !(ready && ownCount === 0) && !anyRows));
  const offlineEmpty = offline && !searching && rows.length === 0;
  // F-245: the map's "Loading places" chip shows exactly while the list
  // below is the skeleton (the body's first rule), before the next paint.
  const skeleton = loading && rows.length === 0 && !list.failed;
  const { setListLoading } = desk;
  useLayoutEffect(() => {
    setListLoading(skeleton);
  }, [skeleton, setListLoading]);
  useLayoutEffect(() => () => setListLoading(false), [setListLoading]);
  // F-186: an empty list's map draws only its head and the empty state.
  const emptyList =
    listMap && list.bar !== null && list.bar.count === 0 && !searching;
  const { setOrder } = desk;
  useEffect(() => {
    setOrder(rows.map((place) => place.id));
  }, [rows, setOrder]);

  const open = (place: PlaceResult) => {
    const index = list.places.findIndex((p) => p.id === place.id);
    if (index >= 0) onOpen(index);
  };
  // While the pane follows the renderer (a pin opened it), the selection
  // catches up without opening it a second time.
  const following = useRef(false);
  const selection = useListSelection<PlaceResult>({
    items: rows,
    getId: placeId,
    onOpen: (place) => {
      if (!following.current) open(place);
    },
    onOpenPage: (place) => navigate.push(placePageHref(place.id, list.listId)),
  });
  const latest = useRef(selection);
  latest.current = selection;
  useEffect(() => {
    const now = latest.current;
    if (selectedId === null) {
      if (now.paneOpen) now.closePane();
      return;
    }
    if (now.paneOpen && now.selectedId === selectedId) return;
    following.current = true;
    now.openPane(selectedId);
    following.current = false;
  }, [selectedId]);

  // The pane's Previous and Next step in the panel's order.
  const { setStepper } = desk;
  useEffect(() => {
    setStepper({
      next: () => latest.current.next(),
      previous: () => latest.current.previous(),
    });
    return () => setStepper(null);
  }, [setStepper]);

  const pick = (id: string) => {
    if (desk.togglePick(id)) {
      feedback("toggle");
      return;
    }
    refusePick();
  };
  const clearPicks = () => {
    const dropped = desk.clearPicks();
    notify("Picks cleared", { undo: () => desk.restorePicks(dropped) });
  };

  // F-114: under mapb's Plan panel this panel is hidden (kept mounted for
  // Back), so its keys are not its own until the list shows again.
  const hidden = desk.planOpen;
  const [sortOpen, setSortOpen] = useState(false);
  useAppKey("t", () => {
    if (hidden || listMap) return false;
    feedback("toggle");
    desk.setView(desk.view === "list" ? "table" : "list");
  });
  useAppKey("s", () => {
    if (hidden || searching || table) return false;
    setSortOpen(true);
  });
  useAppKey("x", () => {
    const id = selection.selectedId;
    if (hidden || id === null) return false;
    pick(id);
  });
  // R-487: the same Add here dialog as its button; the key saves nothing.
  useAppKey("a", () => {
    if (hidden) return false;
    onAddPlace();
  });
  // Esc: the pane is a layer (its own Esc); then the picks; then the
  // selection, as the list selection's own Esc would.
  useAppKey("Escape", () => {
    if (hidden) return false;
    if (selection.paneOpen) {
      selection.closePane();
      return;
    }
    if (desk.picks.length > 0) {
      clearPicks();
      return;
    }
    if (desk.pickMode) {
      desk.setPickMode(false);
      return;
    }
    if (selection.selectedId === null) return false;
    selection.select(null);
  });
  usePageKeys(MAP_PANEL_KEYS);

  // FR-3 (W-D4): the next "In view" page when the column is scrolled near
  // its end; no cap at 500 rows while the server names a next page.
  const scroller = useRef<HTMLDivElement | null>(null);
  useDeskReturn(desk, scroller);
  const endMark = useEndReached<HTMLDivElement>(
    !hidden && !searching && !fromCache && list.hasMore && !list.loadingMore
      ? list.loadMore
      : undefined,
    scroller,
    "0px 0px 800px 0px",
  );

  // W2-D3 (FR-3): once the list holds every row it will, its foot counts
  // the places in view it does not list ("more than" past the cap).
  const rest =
    searching || loading || list.failed
      ? null
      : fromCache
        ? offlineRestWords(keptCount, rows.length)
        : list.hasMore
          ? null
          : inViewRestWords(list.inView, rows.length);

  // R-476: offline the count stays what it was online.
  const picking = desk.picks.length > 0 || desk.pickMode;
  const count = fromCache ? keptCount : list.inView;
  const row = (place: PlaceResult) => {
    const rank = list.ranks.get(place.id) ?? null;
    const props = selection.rowProps(place.id);
    const isOpen = place.id === selectedId;
    const isSelected = place.id === selection.selectedId;
    const picked = desk.isPicked(place.id);
    const lit = place.id === desk.hoveredId || isSelected || picked;
    const label = placeRowLabel(place, origin, rank, units);
    return (
      <li
        key={place.id}
        ref={props.ref}
        data-selected={isSelected ? "" : undefined}
        onMouseEnter={() => desk.setHovered(place.id)}
        onMouseLeave={() => desk.setHovered(null)}
        className={cn(
          "group/row relative flex items-center gap-3 px-4",
          // R-484: the resting pick box has its own room before the picture.
          !listMap && !picking && "any-pointer-coarse:pl-4 pl-8",
          lit && "bg-raised",
          isOpen && "bg-sel ring-2 ring-ring ring-inset",
        )}
      >
        {(picking || !listMap) && (
          <Checkbox
            checked={picked}
            onCheckedChange={() => pick(place.id)}
            aria-label={`Pick ${place.name}`}
            className={cn(
              "z-10",
              // MAP-21: at rest the box waits in its own room at the row's start and shows
              // under the pointer or the focus, so nothing shifts.
              // VD-10: touch has no pointer to rest on a row, so with it the
              // box always shows, in the row, on a 44 px target.
              "any-pointer-coarse:before:absolute any-pointer-coarse:before:-inset-3.25 any-pointer-coarse:before:content-['']",
              picking
                ? "relative size-5"
                : "any-pointer-coarse:pointer-events-auto any-pointer-coarse:relative any-pointer-coarse:top-auto any-pointer-coarse:size-5 any-pointer-coarse:translate-y-0 any-pointer-coarse:opacity-100 absolute top-1/2 left-2 size-4 -translate-y-1/2 pointer-events-none bg-background opacity-0 focus-visible:opacity-100 group-hover/row:pointer-events-auto group-hover/row:opacity-100",
            )}
          />
        )}
        <PlaceRow
          className="min-w-0 flex-1"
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
              // F-276: the row's focus control, ahead of a pick box.
              data-row-focus=""
              // F-35: the pane (`id="place-pane"`) is mounted only while a
              // place is open, so the row names it only then.
              aria-controls={selectedId !== null ? "place-pane" : undefined}
              aria-current={isOpen ? "true" : undefined}
              aria-label={
                picking
                  ? `${label}, ${picked ? "picked" : "not picked"}`
                  : label
              }
              onClick={(event) => {
                if (event.metaKey || event.ctrlKey) pick(place.id);
                else props.onClick();
              }}
              {...pressFeedback()}
              className={cn(
                "text-left outline-none after:absolute after:inset-0 focus-visible:after:outline-2 focus-visible:after:outline-act-ink focus-visible:after:-outline-offset-2",
                // DESK-26: the open row's ring is the one ring.
                isOpen && "focus-visible:after:outline-none",
              )}
            >
              {place.name}
            </button>
          }
        />
      </li>
    );
  };

  const body = () => {
    if (list.failed) {
      return (
        <div role="alert" data-slot="map-list" className="px-4 pt-6">
          <EmptyState
            // F-287: the board's alert glyph above the line.
            illustration={
              <span data-slot="map-error-glyph" className="contents">
                <ErrorIcon aria-hidden strokeWidth={ICON_STROKE} />
              </span>
            }
            title="Couldn’t load places"
            action={
              <Button
                variant="outline"
                onClick={() => {
                  feedback("press");
                  list.retry();
                }}
              >
                Try again
              </Button>
            }
          />
        </div>
      );
    }
    // An empty list knows it is empty from its own count (DSB-22, F-186).
    if (emptyList && list.bar !== null) {
      return (
        <div role="status" data-slot="map-list-empty" className="px-4 pt-6">
          <EmptyState
            illustration={<EmptyDisc />}
            title="No places on this list yet"
            action={
              <Button asChild>
                <Link href={listAddHref(list.bar.id)}>Add a place</Link>
              </Button>
            }
          />
        </div>
      );
    }
    if (loading && rows.length === 0) {
      return (
        <div
          data-slot="map-list"
          aria-busy="true"
          className="flex flex-col px-4"
        >
          <span className="sr-only">Loading places</span>
          {[0, 1, 2, 3, 4, 5].map((n) => (
            <div key={n} className="flex min-h-15 items-center gap-3">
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
    if (rows.length === 0) {
      return (
        <div role="status" data-slot="map-list" className="px-4 pt-6">
          {searching ? (
            <SearchNone
              query={list.query}
              filters={list.searchFilters ?? []}
              onClearFilters={list.clearFilters}
              onAddPlace={onAddPlace}
            >
              <Button variant="link" asChild>
                <a
                  data-slot="map-search-google"
                  href={googleMapsSearchHref(list.query)}
                  target="_blank"
                  rel="noopener noreferrer"
                >
                  Search Google Maps
                </a>
              </Button>
            </SearchNone>
          ) : offline ? (
            // FR-23 (F-249): what is wrong, and what comes back.
            <MapOfflineEmpty />
          ) : list.visited ? (
            // F-77 (FR-11): only places you've been; say so, and a way out.
            <EmptyState
              illustration={<EmptyDisc />}
              title="No visited places in view"
              description="Move the map, or clear Visited to see every place."
              action={
                <Button onClick={list.clearVisited}>Clear Visited</Button>
              }
            />
          ) : (
            <NoneInView
              nearest={list.towns[0]}
              onShowPoints={onShowPoints}
              onAddPlace={onAddPlace}
            />
          )}
        </div>
      );
    }
    if (table) {
      return (
        <PlaceTable
          places={rows}
          origin={origin}
          ranks={list.ranks}
          selectedId={selection.selectedId}
          openId={selectedId}
          hoveredId={desk.hoveredId}
          isPicked={desk.isPicked}
          onOpen={(place) => selection.rowProps(place.id).onClick()}
          onPick={(place) => pick(place.id)}
          onHover={desk.setHovered}
          rowRef={(id) => selection.rowProps(id).ref}
          initialSort={
            sort === "name"
              ? { column: "name", direction: "asc" }
              : sort === "nearest"
                ? { column: "distance", direction: "asc" }
                : sort === "added"
                  ? { column: "added", direction: "desc" }
                  : { column: "rank", direction: "asc" }
          }
        />
      );
    }
    if (searching) {
      return searchViewGroups(rows, list.bounds, list.query).map((group) => (
        <section
          key={group.title ?? "all"}
          aria-label={group.title ?? "Places"}
          className="flex flex-col"
        >
          {group.title !== null && (
            <div className="flex min-h-11 items-baseline gap-2 px-4">
              <h3 className="t-head m-0 font-normal text-ink">{group.title}</h3>
              <span className="t-cap tabular text-ink-2">
                {group.places.length}
              </span>
            </div>
          )}
          <ul
            aria-label={group.title ?? "Places"}
            className="m-0 flex list-none flex-col p-0"
          >
            {group.places.map(row)}
          </ul>
        </section>
      ));
    }
    return (
      <ul
        aria-label="In view"
        data-slot="map-list"
        className="m-0 flex list-none flex-col p-0"
      >
        {rows.map(row)}
      </ul>
    );
  };

  return (
    <aside
      data-slot="map-column"
      aria-label={list.bar?.name || "Places"}
      className={cn(
        "flex h-full shrink-0 flex-col border-edge border-r bg-background",
        table ? "w-190" : "w-100",
      )}
    >
      <div className="flex flex-col gap-4 px-4 pt-3 pb-3">
        {list.bar !== null ? (
          <header className="flex items-center gap-1">
            <Button variant="ghost" size="icon" asChild className="-ml-2">
              <Link
                href={listHref}
                onClick={toList}
                aria-label={`Back to ${list.bar.name || "the list"}`}
              >
                <ChevronLeft aria-hidden strokeWidth={ICON_STROKE} />
              </Link>
            </Button>
            <div className="flex min-w-0 flex-1 flex-col">
              {list.bar.failed ? (
                <ListNameFailed />
              ) : list.bar.name === "" ? (
                <Skeleton className="h-6 w-2/3 rounded-sm" />
              ) : (
                <h2 className="t-title m-0 line-clamp-2 text-ink">
                  {list.bar.name}
                </h2>
              )}
              {list.bar.meta !== null && (
                <span className="t-cap truncate text-ink-2">
                  {list.bar.meta}
                </span>
              )}
            </div>
            {list.bar.failed && list.retryBar && (
              <RetryListName onRetry={list.retryBar} />
            )}
            <MapOptions
              theme={theme}
              onThemeChange={onThemeChange}
              onAddPlace={onAddPlace}
            />
          </header>
        ) : (
          <div className="flex items-center gap-2">
            <h2 className="t-title m-0 flex-1 text-ink">Map</h2>
            <SegmentedControl
              aria-label="View"
              size="sm"
              options={VIEWS}
              value={desk.view}
              onValueChange={desk.setView}
            />
            <MapOptions
              theme={theme}
              onThemeChange={onThemeChange}
              onAddPlace={onAddPlace}
              onPlan={() => {
                // The boxes are the list's; the table has none.
                desk.setView("list");
                desk.setPickMode(true);
              }}
            />
          </div>
        )}
        {list.bar === null && (
          // F-132: /map draws no header search, so "/" (the shell's
          // `focusSearch`) finds this field as the screen's search.
          <div data-app-search="" className="contents">
            <MapSearchRow
              variant="desktop"
              search={list.search}
              resetKey={list.resetKey}
              searching={list.loading && searching}
              onSearch={list.setSearch}
            />
          </div>
        )}
        {list.bar !== null ? (
          !emptyList && (
            <BandFilters
              bands={list.bands}
              onBandsChange={list.setBands}
              wrap
            />
          )
        ) : (
          <PlaceFilters
            variant="desktop"
            kinds={list.kinds}
            mine={list.mine}
            mineAvailable={list.mineAvailable}
            onKindsChange={list.setKinds}
            onMineChange={list.setMine}
            visited={list.visited}
            onVisitedClear={list.clearVisited}
          />
        )}
        {/* F-188: the board's offline line, over the kept places. */}
        <OfflineStrip placed className="-mb-3" />
        {!emptyList && !offlineEmpty && (
          <div className="flex min-h-11 items-center gap-3">
            <h2 className="t-title m-0 text-ink">
              {searching ? "Places" : "In view"}
            </h2>
            {/* DSB-15: a count only once there is one; a zero is a claim. */}
            {!loading && !list.failed && (
              <span className="t-title tabular text-ink-2">
                {inViewCountText(count)}
                {(list.bar?.count ?? 0) > 0 ? ` of ${list.bar?.count}` : ""}
              </span>
            )}
            {/* MAP-20: the table's headings are its sort, and say so. */}
            {!searching && !table && (
              <MapSortPopover
                className="ml-auto"
                value={sort}
                onValueChange={desk.setSort}
                open={sortOpen}
                onOpenChange={setSortOpen}
                unavailable={origin === null ? ["nearest"] : []}
                unavailableNote="Needs your location"
              />
            )}
          </div>
        )}
      </div>
      <div ref={scroller} className="min-h-0 flex-1 overflow-y-auto pb-4">
        {body()}
        {!searching && !fromCache && list.hasMore && (
          <div
            ref={endMark}
            data-slot="map-list-more"
            className="t-cap px-4 py-3 text-ink-2"
          >
            {list.loadingMore ? "Loading more places…" : null}
          </div>
        )}
        {rest !== null && (
          <p
            data-slot="map-list-rest"
            className="t-cap m-0 px-4 py-3 text-ink-2"
          >
            {rest}
          </p>
        )}
      </div>
      {!listMap && <PickBar />}
    </aside>
  );
}

const placeId = (place: PlaceResult) => place.id;

/**
 * R-528: keeps the picks, the plan, the view and the list's place on the
 * map's history entry, and puts the list back where Back finds it.
 */
function useDeskReturn(
  { picks, placeOf, pickMode, planOpen, view, sort }: MapDesk,
  scroller: RefObject<HTMLDivElement | null>,
) {
  const query = useSearchParams()?.toString() ?? "";
  const top = useRef(0);
  useLayoutEffect(() => {
    const el = scroller.current;
    top.current = readDeskReturn()?.top ?? 0;
    if (el === null || top.current === 0) return;
    return restoreWhenTall(el, top.current);
  }, [scroller]);
  // biome-ignore lint/correctness/useExhaustiveDependencies: written again when a filter's replace makes the entry's state anew.
  useEffect(() => {
    const keep = () =>
      writeDeskReturn({
        picks,
        places: picks.flatMap((id) => placeOf(id) ?? []),
        pickMode,
        planOpen,
        view,
        sort,
        top: top.current,
      });
    keep();
    const el = scroller.current;
    if (el === null) return;
    let frame = 0;
    const onScroll = () => {
      // Hidden under the plan, the list has no place of its own.
      if (el.clientHeight === 0) return;
      top.current = Math.round(el.scrollTop);
      if (frame !== 0) return;
      frame = requestAnimationFrame(() => {
        frame = 0;
        keep();
      });
    };
    el.addEventListener("scroll", onScroll, { passive: true });
    return () => {
      el.removeEventListener("scroll", onScroll);
      cancelAnimationFrame(frame);
    };
  }, [picks, placeOf, pickMode, planOpen, view, sort, scroller, query]);
}

function EmptyDisc() {
  return (
    <span className="flex size-24 items-center justify-center rounded-full bg-raised text-glyph [&_svg]:size-12">
      <PlaceGlyph aria-hidden strokeWidth={ICON_STROKE} />
    </span>
  );
}
