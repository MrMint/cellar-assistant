"use client";

import { type ReactNode, useEffect, useRef, useState } from "react";
import { EmptyState } from "@/components/app/EmptyState";
import {
  ChevronLeft,
  ICON_STROKE,
  Lists,
  Place as PlaceGlyph,
} from "@/components/app/icons";
import { Link } from "@/components/app/Link";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { feedback } from "@/lib/feedback";
import { MapPanel } from "../desktop/MapPanel";
import type { MapList } from "../hooks/useMapList";
import type { MapTheme } from "../maplibre/palette";
import { usePlacesTileFilterTimeout } from "../maplibre/tiles";
import type { UserLocation } from "../types";
import { TownChips } from "./BeyondChip";
import type { DockDetent } from "./dock";
import { inViewCountText } from "./in-view-count";
import { MapDock } from "./MapDock";
import { MapOptions } from "./MapOptions";
import { MapSearchRow } from "./MapSearchRow";
import { MapStatusPill, mapListStatus, mapPillStatus } from "./MapStatusPill";
import { searchViewGroups } from "./map-places";
import type { OwnPoint } from "./own-places";
import { BandFilters, PlaceFilters } from "./PlaceFilters";
import { PlaceList } from "./PlaceList";

type MapPlacesProps = {
  list: MapList;
  origin: UserLocation | null;
  theme: MapTheme;
  onThemeChange: (theme: MapTheme) => void;
  onOpen: (index: number) => void;
  onAddPlace: () => void;
  /** F-33, H5-156: take the map to some of your places (a town chip). */
  onShowPoints: (points: readonly OwnPoint[]) => void;
  /** MAP-2: move the map to a search's hits. */
  onShowHits?: () => void;
  selectedId?: string | null;
};

/**
 * Where an empty list's Add a place goes (Q-98): that list's add sheet, the
 * same door as the tier list's own "Add a place", never the new-place form.
 */
export function listAddHref(listId: string): string {
  return `/tier-lists/${listId}?add=1`;
}

/** The list's own page, where a list's map's back goes (PLC-20). */
export function listHref(listId: string): string {
  return `/tier-lists/${listId}`;
}

function Filters({
  list,
  variant,
}: MapPlacesProps & { variant: "phone" | "desktop" }) {
  if (variant === "phone" && list.bar !== null) {
    return (
      <BandFilters
        bands={list.bands}
        onBandsChange={list.setBands}
        className="-mx-4 px-4"
      />
    );
  }
  return (
    <PlaceFilters
      variant={variant}
      kinds={list.kinds}
      total={list.total}
      mine={list.mine}
      mineAvailable={list.mineAvailable}
      onKindsChange={list.setKinds}
      onMineChange={list.setMine}
      listName={list.listName}
      visited={list.visited}
      onVisitedClear={list.clearVisited}
      className={variant === "phone" ? "-mx-4 px-4" : "-mx-6 px-6 pb-4"}
    />
  );
}

function Rows({
  list,
  origin,
  onOpen,
  onAddPlace,
  onShowPoints,
  selectedId,
  onShowOnMap,
  headed,
}: MapPlacesProps & { onShowOnMap?: () => void; headed?: boolean }) {
  return (
    <PlaceList
      places={list.places}
      origin={origin}
      title={list.title}
      headed={headed}
      loading={list.loading}
      failed={list.failed}
      query={list.query}
      globalSearch={list.globalSearch}
      selectedId={selectedId}
      ranks={list.ranks}
      onOpen={onOpen}
      onAddPlace={onAddPlace}
      onSearchEverywhere={() => list.setGlobalSearch(true)}
      onShowOnMap={onShowOnMap}
      emptyList={
        list.bar !== null && list.bar.count === 0
          ? { href: listAddHref(list.bar.id) }
          : null
      }
      clustered={list.clustered}
      pointsOnly={list.pointsOnly}
      viewKey={list.viewKey}
      onEndReached={
        list.hasMore && !list.loadingMore ? list.loadMore : undefined
      }
      visited={list.visited}
      onClearVisited={list.clearVisited}
      filters={list.searchFilters}
      onClearFilters={list.clearFilters}
      nearest={list.towns[0]}
      onShowPoints={onShowPoints}
      offline={list.offline}
    />
  );
}

function SearchRow({
  list,
  theme,
  onThemeChange,
  onAddPlace,
  variant,
}: MapPlacesProps & { variant: "phone" | "desktop" }) {
  return (
    <MapSearchRow
      variant={variant}
      search={list.search}
      resetKey={list.resetKey}
      searching={list.loading && list.query !== ""}
      onSearch={list.setSearch}
      globalSearch={list.globalSearch}
      onGlobalSearchChange={list.setGlobalSearch}
      theme={theme}
      onThemeChange={onThemeChange}
      onAddPlace={onAddPlace}
      onBack={
        variant === "phone" && list.search.trim() !== ""
          ? list.clearSearch
          : undefined
      }
    />
  );
}

/**
 * A list's map's top bar (Map board `list-map`, N-34, PLC-20): back to the
 * list, its name, who sees it and how many places, as one card over the
 * map. Loading, the name is a skeleton line (`list-map-loading`).
 */
export function MapListBar({
  bar,
  options,
  onRetry,
}: {
  bar: NonNullable<MapList["bar"]>;
  /** The name could not be read: ask again (VL-7). */
  onRetry?: () => void;
  /** F-67: the bar's ⋯, Map options (Map board `list-map`). */
  options?: ReactNode;
}) {
  return (
    <header
      data-slot="map-list-bar"
      className="flex min-h-14 items-center gap-1 rounded-md bg-surface-1 py-1 pr-3 pl-1 shadow-md"
    >
      <Button variant="ghost" size="icon" asChild>
        <Link href={listHref(bar.id)} aria-label="Back to the list">
          <ChevronLeft aria-hidden strokeWidth={ICON_STROKE} />
        </Link>
      </Button>
      <div className="flex min-w-0 flex-1 flex-col">
        {bar.failed ? (
          <ListNameFailed />
        ) : bar.name === "" ? (
          <Skeleton className="h-5 w-2/3 rounded-sm" />
        ) : (
          <h2 className="t-head m-0 truncate font-normal text-ink">
            {bar.name}
          </h2>
        )}
        {bar.meta !== null && (
          <span className="t-cap truncate text-ink-2">{bar.meta}</span>
        )}
      </div>
      {bar.failed && onRetry && <RetryListName onRetry={onRetry} />}
      {options}
    </header>
  );
}

/** VL-7: a list's map whose name could not be read says so. */
export function ListNameFailed() {
  return (
    <p role="status" className="t-body m-0 text-ink-2">
      Couldn't load the name
    </p>
  );
}

export function RetryListName({ onRetry }: { onRetry: () => void }) {
  return (
    <Button
      variant="outline"
      className="shrink-0"
      onClick={() => {
        feedback("press");
        onRetry();
      }}
    >
      Try again
    </Button>
  );
}

/**
 * The dock's head when the map, not the list, is the point (a list's map;
 * search hits shown on the map, PLC-18): what is counted, and Show list.
 */
function CountHead({
  title,
  count,
  onShowList,
}: {
  title: string;
  count: ReactNode;
  /** Absent once the list is up (VQ-14). */
  onShowList?: () => void;
}) {
  return (
    <div className="flex min-h-11 items-center gap-2">
      <h2 className="t-title m-0 font-light text-ink">{title}</h2>
      <span className="t-cap tabular text-ink-2">{count}</span>
      {onShowList && (
        <Button
          variant="outline"
          className="ml-auto"
          onClick={() => {
            feedback("press");
            onShowList();
          }}
        >
          <Lists aria-hidden strokeWidth={ICON_STROKE} />
          Show list
        </Button>
      )}
    </div>
  );
}

/**
 * The detent the dock shows: it starts down at peek (N-17, PLC-12), and
 * follows the renderer's own calls after that (a search lifts it to full).
 */
function useDockDetent(
  detent: DockDetent,
  onDetentChange: (detent: DockDetent) => void,
  start: DockDetent,
): [DockDetent, (detent: DockDetent) => void] {
  const [shown, setShown] = useState<DockDetent>(start);
  const first = useRef(true);
  useEffect(() => {
    if (first.current) {
      first.current = false;
      return;
    }
    setShown(detent);
  }, [detent]);
  return [
    shown,
    (next) => {
      setShown(next);
      onDetentChange(next);
    },
  ];
}

/** Where the dock starts (N-17, PLC-12, F-72): down at peek. */
export const DOCK_START: DockDetent = "peek";

/**
 * F-66 (Map board `list-map-empty`): a list's map whose list holds nothing
 * once it has loaded. Its dock stands at rest holding the empty frame.
 */
export function isEmptyListMap(list: MapList): boolean {
  return (
    list.bar !== null &&
    list.bar.count === 0 &&
    !list.loading &&
    !list.failed &&
    list.query === ""
  );
}

/** "3", or "1 of 3" while hits lie beyond the view (MAP-2). */
function hitsInViewText(list: MapList): string {
  const total = list.places.length;
  const shown =
    searchViewGroups(list.places, list.bounds).find(
      (group) => group.title === "In view",
    )?.places.length ?? 0;
  return shown === 0 || shown === total ? `${total}` : `${shown} of ${total}`;
}

/** The empty list's frame: the pin, the line, a solid Add a place. */
function EmptyListFrame({ listId }: { listId: string }) {
  return (
    <div data-slot="map-list-empty" className="pt-4 pb-2">
      <EmptyState
        illustration={
          <span className="flex size-24 items-center justify-center rounded-full bg-raised text-glyph [&_svg]:size-12">
            <PlaceGlyph aria-hidden strokeWidth={ICON_STROKE} />
          </span>
        }
        title="No places on this list yet"
        action={
          <Button asChild>
            <Link href={listAddHref(listId)}>Add a place</Link>
          </Button>
        }
      />
    </div>
  );
}

/** The phone's dock over the map (Map board). */
export function MapPlacesDock({
  mapHeight,
  detent: askedDetent,
  onDetentChange,
  startDetent = DOCK_START,
  hidden,
  above,
  ...props
}: MapPlacesProps & {
  mapHeight: number;
  detent: DockDetent;
  onDetentChange: (detent: DockDetent) => void;
  /** MAP-13: where Back left the dock, else its start. */
  startDetent?: DockDetent;
  hidden: boolean;
  above?: ReactNode;
}) {
  const { list } = props;
  const [detent, setDetent] = useDockDetent(
    askedDetent,
    onDetentChange,
    startDetent,
  );
  // PLC-18: a search's hits shown on the map, the list put away.
  const [onMap, setOnMap] = useState(false);
  const searching = list.query !== "";
  useEffect(() => {
    if (!searching) setOnMap(false);
  }, [searching]);

  const emptyList = isEmptyListMap(list);
  // F-66: an empty list's dock stands at rest, the frame in full view.
  // biome-ignore lint/correctness/useExhaustiveDependencies: once, as it turns empty
  useEffect(() => {
    if (emptyList) setDetent("rest");
  }, [emptyList]);

  // F-29 (FR-8): a filtered tile the server gave up on says "zoom in"
  // rather than leaving the map empty, over In view's failure (W2-P1).
  const tooMany = usePlacesTileFilterTimeout();
  const status = mapPillStatus(mapListStatus(list), tooMany);
  // H5-156: the town chips row under the top bar, while the map shows.
  const towns =
    !emptyList && !tooMany && detent !== "full" && list.towns.length > 0
      ? list.towns
      : null;
  const top =
    list.bar !== null || status !== null || towns !== null ? (
      <>
        {list.bar !== null && (
          <MapListBar
            bar={list.bar}
            onRetry={list.retryBar}
            options={
              <MapOptions
                theme={props.theme}
                onThemeChange={props.onThemeChange}
                onAddPlace={props.onAddPlace}
              />
            }
          />
        )}
        {towns !== null && (
          <TownChips chips={towns} onShow={props.onShowPoints} />
        )}
        {status !== null && (
          <div className="flex justify-center">
            <MapStatusPill status={status} onRetry={list.retry} />
          </div>
        )}
      </>
    ) : undefined;

  const listMap = list.bar !== null;
  const head =
    emptyList && list.bar !== null ? (
      <EmptyListFrame listId={list.bar.id} />
    ) : searching && onMap ? (
      <CountHead
        title="Places"
        count={hitsInViewText(list)}
        onShowList={() => {
          setOnMap(false);
          setDetent("full");
        }}
      />
    ) : listMap && !searching ? (
      // The band chips ride in the head so peek shows them (list-map).
      <div className="flex flex-col gap-2">
        <CountHead
          title="In view"
          count={
            list.bar?.count != null
              ? `${inViewCountText(list.inView)} of ${list.bar.count}`
              : inViewCountText(list.inView)
          }
          onShowList={detent === "peek" ? () => setDetent("rest") : undefined}
        />
        <Filters {...props} variant="phone" />
      </div>
    ) : (
      // The kind chips ride in the head with the search, so peek shows them
      // (Map board `places`, F-72).
      <div className="flex flex-col gap-2">
        <SearchRow {...props} variant="phone" />
        {!searching && <Filters {...props} variant="phone" />}
      </div>
    );

  return (
    <MapDock
      mapHeight={mapHeight}
      detent={detent}
      onDetentChange={setDetent}
      hidden={hidden}
      above={above}
      top={top}
      head={head}
    >
      {!emptyList && !(listMap && !searching && detent === "peek") && (
        <Rows
          {...props}
          headed={listMap && !searching}
          onShowOnMap={() => {
            setOnMap(true);
            setDetent("peek");
            props.onShowHits?.();
          }}
        />
      )}
    </MapDock>
  );
}

/**
 * Desktop places' left panel (J-50, Map-desktop): `desktop/MapPanel`. The
 * renderer mounts it here, beside the map.
 */
export function MapPlacesColumn(props: MapPlacesProps) {
  return (
    <MapPanel
      list={props.list}
      origin={props.origin}
      theme={props.theme}
      onThemeChange={props.onThemeChange}
      onOpen={props.onOpen}
      onAddPlace={props.onAddPlace}
      onShowPoints={props.onShowPoints}
      selectedId={props.selectedId}
    />
  );
}
