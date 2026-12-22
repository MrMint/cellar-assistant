"use client";

import Image from "next/image";
import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import { useQuery } from "urql";
import { FilterChip } from "@/components/app/FilterChip";
import {
  ChevronRight,
  ICON_STROKE,
  MyLocation,
  Place,
} from "@/components/app/icons";
import { BAND_FILL, bandName } from "@/components/app/parts/Rank";
import { ShowMore } from "@/components/app/ShowMore";
import {
  useWhere,
  useWhereCellars,
  useWherePick,
  WHERE_PLACE_WITHIN_METERS,
} from "@/components/capture/where";
import { locationPrePromptVisible } from "@/components/map/hooks/geolocation-store";
import { useGeolocation } from "@/components/map/hooks/useGeolocation";
import { nearestZoom } from "@/components/map/maplibre/opening-view";
import { formatCategoryName } from "@/components/map/places/place-utils";
import { LoadErrorRow } from "@/components/shell/ShellMessage";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { useUnits, useUnitsKnown } from "@/components/user/units";
import { breakpointUp, useMediaQuery } from "@/hooks/useMediaQuery";
import { useReread } from "@/hooks/useReread";
import { now } from "@/lib/clock";
import type { CachedLocation } from "@/lib/geo-cookie/parse";
import { cn } from "@/lib/utils";
import { SEE_ALL_CLASS, SectionHead, SeeAllChevron } from "./HomeLayout";
import { AT_PLACE_METRES, formatMetres, metresBetween } from "./landing";
import { markNearOver, NEAR_HOLD_MS, nearIsOver } from "./NearLimit";
import {
  NEAR_READ,
  type NearPlace,
  type NearSlot,
  nearOrigin,
  nearPlacement,
  nearPlacesFromNodes,
  nearRowWords,
  nearView,
  servedSlot,
} from "./near";
import { PressLink } from "./PressLink";
import { HomeNearbyPlacesQuery, HomePlacePointQuery } from "./queries";

export { NEAR_READ };
/** Rows before Show more, and how many each Show more adds (Landing "near"). */
export const NEAR_ROWS = 6;

/** A kind chip: one category and how many places near you are it. */
export type NearChip = {
  readonly category: string;
  readonly label: string;
  readonly count: number;
};

/**
 * Near's kind chips (HOM-65): each category the places near you have, with
 * its count, the most common first; ties keep the nearest's order.
 */
export const nearChips = (places: readonly NearPlace[]): NearChip[] => {
  const counts = new Map<string, number>();
  for (const place of places) {
    if (place.primaryCategory === "") continue;
    counts.set(
      place.primaryCategory,
      (counts.get(place.primaryCategory) ?? 0) + 1,
    );
  }
  return Array.from(counts, ([category, count]) => ({
    category,
    label: formatCategoryName(category),
    count,
  })).sort((a, b) => b.count - a.count);
};

/** {@link NearHold}'s height: head, chips (phone), six rows, Show more. */
const HELD_HEIGHT = "min-h-135 md:min-h-122";

const noSubscribe = () => () => {};
/** False in the server's HTML and while React adopts it; true otherwise. */
const useInBrowser = (): boolean =>
  useSyncExternalStore(
    noSubscribe,
    () => true,
    () => false,
  );

/**
 * Near's place while it is on its way (VB-3): at a picked place it will come,
 * so the room is there from the first paint, and `HomeSlot` draws nothing
 * under it until Near is in (or turns out to have nothing). The pick lives in
 * this browser, so the server's copy shows only by the mark on `<html>`
 * (`WHERE_KIND_SCRIPT`), as "You're at" does.
 */
export function NearHold({
  onLate,
  over = false,
}: {
  onLate?: () => void;
  /** The wait ran out before this one took over: nothing waits again. */
  over?: boolean;
}) {
  const inBrowser = useInBrowser();
  const picked = useWherePick();
  const [late, setLate] = useState(over);
  useEffect(() => {
    const timer = setTimeout(() => {
      setLate(true);
      onLate?.();
    }, NEAR_HOLD_MS);
    return () => clearTimeout(timer);
  }, [onLate]);
  if (inBrowser && picked?.kind !== "place") return null;
  return (
    <section
      aria-hidden
      data-near-hold={!inBrowser ? "marked" : late ? "late" : "on"}
      className={cn(
        "flex-col gap-2",
        HELD_HEIGHT,
        inBrowser ? "flex" : "hidden [[data-where=place]_&]:flex",
      )}
    >
      <SectionHead
        id="nearby-hold-heading"
        title={picked?.kind === "place" ? `Near ${picked.name}` : "Near"}
      />
      <div className="flex gap-2 md:hidden">
        {[0, 1, 2].map((key) => (
          <Skeleton key={key} className="h-11 w-20 rounded-md" />
        ))}
      </div>
      <div className="flex flex-col rounded-md bg-card">
        {Array.from({ length: NEAR_ROWS }, (_, row) => (
          // biome-ignore lint/suspicious/noArrayIndexKey: placeholders have no identity.
          <div key={row} className="flex h-16 items-center gap-3 px-3">
            <Skeleton className="size-10 shrink-0 rounded-sm" />
            <div className="flex flex-1 flex-col gap-2">
              <Skeleton className="h-3.5 w-44" />
              <Skeleton className="h-3 w-3/5" />
            </div>
          </div>
        ))}
      </div>
    </section>
  );
}

/**
 * Near after Open while it is on its way (VB-3). On a phone Activity comes
 * under it, so `HomeSlot` draws no Activity until Near is in or has nothing,
 * or {@link NEAR_HOLD_MS} is up. "nowhere" is the server's own answer giving
 * way to a "Not at a place" it can't see: it counts only with that mark on
 * `<html>`.
 */
export function NearPending({
  when = "always",
}: {
  when?: "always" | "nowhere";
}) {
  const [late, setLate] = useState(false);
  useEffect(() => {
    const timer = setTimeout(() => {
      setLate(true);
      if (when === "always") markNearOver("all");
    }, NEAR_HOLD_MS);
    return () => clearTimeout(timer);
  }, [when]);
  return late ? null : <span hidden data-near-pending={when} />;
}

/** Half a phone's map, clear of its edges: what the Map link's zoom holds. */
const MAP_HALF_PX = 140;

/**
 * VB-4: the Map link beside "Near <place>" opens the map around that place,
 * close enough to hold the nearest rows. It names a view, not where you are.
 * `at` is a place's own point, never your position, which stays out of the
 * address; "Near you" is the plain map, which opens on you.
 */
export const nearMapHref = (
  at: { readonly lat: number; readonly lng: number } | null,
  places: readonly Pick<NearPlace, "coordinates">[],
): string => {
  if (at === null) return "/map";
  const zoom = nearestZoom({
    at: { latitude: at.lat, longitude: at.lng },
    points: places.map(({ coordinates: [lng, lat] }) => ({ lng, lat })),
    halfPx: MAP_HALF_PX,
  });
  return `/map?lat=${at.lat.toFixed(5)}&lng=${at.lng.toFixed(5)}&z=${zoom.toFixed(2)}`;
};

/** D14's one line, Home's version: why we are about to ask. */
export const HOME_LOCATION_COPY =
  "Use your location to see bars, shops and restaurants near you.";

/**
 * Home's Near (X10, D14; Landing "near", HOM-65). Nothing here asks the browser by itself: when the
 * browser has not been asked yet, the app says why in one line first, and
 * only "Use my location" raises the browser's prompt (the same store the
 * map uses, so a "Not now" here holds there too, for the session). Once
 * there is a position — or a cookie from an earlier one — it is the nearby
 * strip; a refusal shows nothing.
 */
export function NearbySection({
  initialPlaces,
  cachedLocation,
  slot = "after-open",
}: {
  initialPlaces?: NearPlace[];
  cachedLocation?: CachedLocation | null;
  /**
   * Which of Home's two Near slots this is (F-182): Home draws both, and
   * each draws only when Near belongs there, so Near moves up under To
   * finish when you are at a place.
   */
  slot?: NearSlot;
}) {
  const geo = useGeolocation();
  const inBrowser = useInBrowser();
  const placePicked = useWherePick()?.kind === "place";
  const [asked, setAsked] = useState(false);
  const hasInitial = initialPlaces !== undefined && initialPlaces.length > 0;
  const noPosition = !hasInitial && cachedLocation == null && !placePicked;

  // VL-4: whether the ask comes is known in a moment; Activity waits for it.
  if (noPosition && geo.permission === "unknown") {
    if (slot === "after-open") return <NearPending />;
    return inBrowser ? null : <NearHold />;
  }
  if (noPosition && locationPrePromptVisible(geo)) {
    if (slot === "at-place") return null;
    return (
      <section aria-labelledby="nearby-heading" className="flex flex-col gap-2">
        <SectionHead id="nearby-heading" title="Nearby" />
        <div className="flex flex-col gap-3 rounded-md border border-edge bg-card px-3.5 py-3">
          <p className="t-body m-0 flex items-start gap-2 text-ink">
            <MyLocation
              aria-hidden
              strokeWidth={ICON_STROKE}
              className="mt-0.5 size-4 shrink-0 text-glyph"
            />
            {HOME_LOCATION_COPY}
          </p>
          <div className="flex justify-end gap-2">
            <Button variant="quiet" onClick={geo.dismiss}>
              Not now
            </Button>
            <Button
              variant="secondary"
              onClick={() => {
                setAsked(true);
                geo.request();
              }}
            >
              Use my location
            </Button>
          </div>
        </div>
      </section>
    );
  }

  const list = (
    <NearList
      initialPlaces={initialPlaces}
      cachedLocation={cachedLocation}
      slot={slot}
      asked={asked}
    />
  );
  // The server's copy carries both holds too, for the pick it can't see: a
  // place's, or "Not at a place", which sends Near after Open.
  if (slot === "at-place" && !inBrowser) {
    return (
      <>
        <NearHold />
        <NearPending when="nowhere" />
        {list}
      </>
    );
  }
  return list;
}

/**
 * The places near you (Landing "near"): "Near <place>" when you are at one,
 * else "Near you", with the count and Map at the head; kind chips with their
 * counts; the nearest {@link NEAR_ROWS} as rows in one card, and Show more
 * growing the list in place. The server's first read (from the location
 * cookie) draws first; the client then reads {@link NEAR_READ} from the live
 * position, or around the place you said you are at (HOME-4). A failed read draws what was there, or, with nothing there,
 * the one "Couldn't load places" row with Try again (Landing "offline").
 */
function NearList({
  initialPlaces,
  cachedLocation,
  slot,
  asked,
}: {
  initialPlaces?: NearPlace[];
  cachedLocation?: CachedLocation | null;
  slot: NearSlot;
  /** You tapped Use my location: Near comes where you tapped. */
  asked: boolean;
}) {
  const geo = useGeolocation();
  // MC-where, as the where-block reads it: the place you are at, or the
  // cellar it names (F-182).
  const where = useWhere();
  const pick = useWherePick();
  const nowhere = pick?.kind === "none";
  const cellars = useWhereCellars();
  const whereCellar =
    cellars?.find((cellar) => cellar.id === where.cellarId) ?? null;
  const whereCellarName = whereCellar?.name ?? null;
  const [kind, setKind] = useState<string | null>(null);
  const [shown, setShown] = useState(NEAR_ROWS);
  const inBrowser = useInBrowser();
  // VB-3: whether this pick's hold ran out. The one this section took over
  // from, or the page's own, may have already; but a place picked since is a
  // wait of its own, and Near is drawn after it as tall as it is (R-272).
  const [overSince] = useState(() =>
    typeof document === "undefined"
      ? 0
      : document.querySelector('[data-near-hold="late"]') !== null
        ? now()
        : nearIsOver()
          ? now() - performance.now()
          : 0,
  );
  const pickedAt = pick?.at ?? 0;
  const [overFor, setOverFor] = useState<number | null>(null);
  const late = pickedAt <= overSince || pickedAt === overFor;
  // VL-2: what Near took up when it was first drawn, until the person acts.
  const section = useRef<HTMLElement>(null);
  const [first, setFirst] = useState<{
    key: string;
    rows: number;
    chips: boolean;
    height: number;
  } | null>(null);
  const [acted, setActed] = useState(false);
  const goLate = useCallback(() => setOverFor(pickedAt), [pickedAt]);
  // Home-desktop `home`: the right column has no room for the kind chips
  // (they move to Map, through Show more) and its head draws no count.
  const desktop = useMediaQuery(breakpointUp("md"));
  const latitude = geo.location?.latitude ?? cachedLocation?.latitude;
  const longitude = geo.location?.longitude ?? cachedLocation?.longitude;
  // HOME-4: "Near <place>" reads around that place, wherever the phone is.
  // Standing at it (the first read has it at your feet), the first read is
  // already that one; else its point is read, and nothing draws until then.
  // A place the app only guessed is where you stand: read from you.
  const placeId = pick?.kind === "place" ? pick.id : null;
  const guess = placeId === null ? where.place : undefined;
  const here = initialPlaces?.find(
    (place) => place.id === placeId && place.distanceMeters <= AT_PLACE_METRES,
  );
  const pointOf = { id: placeId ?? "" };
  const relocate = useReread(HomePlacePointQuery, pointOf);
  const [located] = useQuery({
    query: HomePlacePointQuery,
    variables: pointOf,
    pause: placeId === null || here !== undefined,
  });
  const atPlace =
    located.data?.place.__typename === "Place" &&
    located.data.place.id === placeId
      ? located.data.place.location
      : null;
  const placePoint =
    placeId === null
      ? null
      : here !== undefined
        ? { lat: here.coordinates[1], lng: here.coordinates[0] }
        : atPlace && { lat: atPlace.lat, lng: atPlace.lng };
  const locating =
    placeId !== null &&
    placePoint === null &&
    (located.fetching || located.operation?.variables.id !== placeId);
  // A place that isn't there is not named: Near you, from where you are.
  const pickedPlace =
    placePoint === null || pick?.kind !== "place"
      ? null
      : { id: pick.id, name: pick.name };
  // F-59: with no location, "Near <cellar>" reads around the cellar's place.
  const origin = nearOrigin({
    place: placePoint,
    live:
      latitude != null && longitude != null
        ? { lat: latitude, lng: longitude }
        : null,
    cellar: where.place === undefined ? whereCellar : null,
  });
  const point = origin?.point ?? null;
  const cellarPlaceId = origin?.cellarPlaceId ?? null;
  const nearPoint = {
    location: point ?? { lat: 0, lng: 0 },
    categories: null,
    limit: NEAR_READ,
    first: NEAR_READ,
  };
  // Not urql's own (H-123): Home's two Nears ask alike, and after a read that
  // failed at once the client ignores a plain second ask.
  const reread = useReread(HomeNearbyPlacesQuery, nearPoint);
  const [result] = useQuery({
    query: HomeNearbyPlacesQuery,
    variables: nearPoint,
    pause: point === null || locating,
  });
  // A read around somewhere else is no stand-in for a place's own.
  const readFrom = result.operation?.variables.location;
  const elsewhere =
    placePoint !== null &&
    here === undefined &&
    (readFrom?.lat !== placePoint.lat || readFrom?.lng !== placePoint.lng);
  const fetched = useMemo(
    () =>
      result.data?.me
        ? nearPlacesFromNodes(
            result.data.me.nearbyPlaces.edges.map((edge) => edge.node),
          )
        : null,
    [result.data],
  );
  const read = elsewhere
    ? undefined
    : (fetched ??
      (pickedPlace === null || here !== undefined ? initialPlaces : undefined));
  // The guess names Near once the rows are from there, not from where you were.
  const readAt = fetched
    ? readFrom
    : cachedLocation && {
        lat: cachedLocation.latitude,
        lng: cachedLocation.longitude,
      };
  const moved =
    readAt != null &&
    point !== null &&
    metresBetween(readAt, point) > WHERE_PLACE_WITHIN_METERS;
  const wherePlace =
    pickedPlace ??
    (guess !== undefined && readAt != null && point !== null && !moved
      ? guess
      : null);
  // Rows still from where you were are drawn as they were until the new ones.
  const viewPoint = moved && placeId === null ? readAt : point;
  const view = useMemo(
    () =>
      nearView({
        places: read ?? [],
        point: { lat: viewPoint?.lat ?? 0, lng: viewPoint?.lng ?? 0 },
        wherePlace,
        nowhere,
        whereCellarName,
        cellarPlaceId,
      }),
    [
      read,
      viewPoint?.lat,
      viewPoint?.lng,
      wherePlace,
      nowhere,
      whereCellarName,
      cellarPlaceId,
    ],
  );
  const places = view.places;
  const chips = useMemo(() => nearChips(places), [places]);
  // VL-2: where Near goes is what you picked, else what the server saw when
  // Home was drawn. A live location that comes later changes its rows and its
  // name, never its place.
  const pickFailed =
    placeId !== null &&
    placePoint === null &&
    !locating &&
    located.error !== undefined;
  const placement = nearPlacement({
    picked: pickedPlace !== null || pickFailed,
    nowhere,
    served: servedSlot(
      initialPlaces ?? [],
      cachedLocation
        ? { lat: cachedLocation.latitude, lng: cachedLocation.longitude }
        : null,
    ),
  });
  // VL-2: not in the server's page, so what it would push down is drawn.
  const cameLate = placement.late && !asked ? "" : undefined;
  const firstKey = `${desktop}|${pick?.at ?? ""}`;
  const room = !acted && first?.key === firstKey ? first : null;
  const drawnRows = Math.min(places.length, NEAR_ROWS, room?.rows ?? NEAR_ROWS);
  useLayoutEffect(() => {
    const height = section.current?.offsetHeight ?? 0;
    if (acted || room !== null || height === 0 || places.length === 0) return;
    setFirst({
      key: firstKey,
      rows: drawnRows,
      chips: chips.length > 1,
      height,
    });
  });

  // VB-3: at a picked place, Near is on its way until its read answers.
  const waiting =
    locating ||
    (placeId !== null &&
      places.length === 0 &&
      result.error === undefined &&
      point !== null &&
      (elsewhere || result.fetching || result.data === undefined));
  if (slot === "at-place" && waiting) {
    return <NearHold key={pickedAt} onLate={goLate} over={late} />;
  }
  if (locating || placement.slot !== slot) return null;
  if (point === null && !pickFailed) return null;
  // Only a picked place's room was held (R-229).
  const held =
    late && slot === "at-place" && placeId !== null ? HELD_HEIGHT : undefined;
  // The server can't see a picked place: its own answer gives way to the hold.
  const unlessPicked =
    slot === "at-place" && !inBrowser
      ? "[[data-where=place]_&]:hidden"
      : undefined;
  // Landing "offline" (F-37): a failed read with nothing to show keeps the
  // section, one row: "Couldn't load places", "You're offline", Try again.
  if (places.length === 0 || pickFailed) {
    if (result.error === undefined && !pickFailed) {
      // Too late to close: what is under it is being read.
      return held === undefined && room === null ? null : (
        <section
          aria-labelledby="nearby-heading"
          className={cn("flex flex-col gap-2", held)}
          style={room === null ? undefined : { minHeight: room.height }}
        >
          <SectionHead id="nearby-heading" title={view.title} />
          <p className="t-body m-0 text-ink-2">No other places near here.</p>
        </section>
      );
    }
    return (
      <section
        aria-labelledby="nearby-heading"
        data-near-late={cameLate}
        className={cn("flex flex-col gap-2", held)}
        style={room === null ? undefined : { minHeight: room.height }}
      >
        <SectionHead
          id="nearby-heading"
          title={pick?.kind === "place" ? `Near ${pick.name}` : view.title}
        />
        <LoadErrorRow
          what="places"
          onRetry={() => void (pickFailed ? relocate() : reread())}
          className="rounded-md bg-card px-3"
        />
      </section>
    );
  }

  const picked =
    kind === null
      ? places
      : places.filter((place) => place.primaryCategory === kind);
  const rows = picked.slice(0, room === null ? shown : drawnRows);
  const showChips =
    chips.length > 1 && !desktop && (room === null || room.chips);
  const guessAt =
    guess && wherePlace === guess
      ? read?.find((place) => place.id === guess.id)?.coordinates
      : undefined;
  const placeAt =
    placePoint ?? (guessAt ? { lat: guessAt[1], lng: guessAt[0] } : null);

  return (
    <section
      aria-labelledby="nearby-heading"
      ref={section}
      data-near-slot={slot}
      data-near-late={cameLate}
      className={cn("flex flex-col gap-2", held, unlessPicked)}
      style={room === null ? undefined : { minHeight: room.height }}
    >
      <SectionHead
        id="nearby-heading"
        title={view.title}
        count={desktop ? undefined : places.length}
        action={
          <PressLink
            href={nearMapHref(
              placeAt ?? (cellarPlaceId === null ? null : point),
              places,
            )}
            className={SEE_ALL_CLASS}
          >
            Map
            <SeeAllChevron />
          </PressLink>
        }
      />
      {showChips && (
        <fieldset className="-mx-4 m-0 flex min-w-0 gap-2 overflow-x-auto border-0 px-4 py-0 [scrollbar-width:none] md:mx-0 md:px-0 [&::-webkit-scrollbar]:hidden">
          <legend className="sr-only">Kind of place</legend>
          <FilterChip
            selected={kind === null}
            onClick={() => {
              setActed(true);
              setKind(null);
              setShown(NEAR_ROWS);
            }}
          >
            All <span className="tabular text-ink-2">{places.length}</span>
          </FilterChip>
          {chips.map((chip) => (
            <FilterChip
              key={chip.category}
              selected={kind === chip.category}
              onClick={() => {
                setActed(true);
                setKind(kind === chip.category ? null : chip.category);
                setShown(NEAR_ROWS);
              }}
            >
              {chip.label}{" "}
              <span className="tabular text-ink-2">{chip.count}</span>
            </FilterChip>
          ))}
        </fieldset>
      )}
      <ul className="m-0 flex list-none flex-col overflow-hidden rounded-md bg-card p-0 [&>li+li_[data-slot=near-body]]:border-t">
        {rows.map((place) => (
          <li key={place.id} data-slot="near-row">
            <NearRow place={place} />
          </li>
        ))}
      </ul>
      {picked.length > rows.length && (
        <ShowMore
          pending={false}
          onClick={() => {
            setActed(true);
            // Rows kept back for want of room come first.
            if (rows.length >= shown) setShown((count) => count + NEAR_ROWS);
          }}
        />
      )}
    </section>
  );
}

/**
 * One place (Landing "near", H5-29): your rank tile ("#n" on its band's
 * fill) when you ranked it, else its photo or the place glyph; the name;
 * "kind · distance · band", or "· Not ranked".
 */
function NearRow({ place }: { place: NearPlace }) {
  const [units] = useUnits();
  const { meta, label } = nearRowWords(place, units);
  // START-26: the server can't know the units, so the distance (and its dot)
  // is held unseen until they are; the row reads "Bar · Good" meanwhile.
  const known = useUnitsKnown();
  const distance = formatMetres(place.distanceMeters, units);
  const [kind = "", standing] = meta.split(`${distance} · `);
  return (
    <div className="relative flex items-center gap-3 pl-3 has-[a[data-slot=link]:active]:bg-raised">
      {place.rank !== null && place.band !== null ? (
        <span
          data-slot="rank-tile"
          data-band={place.band}
          className={`t-head tabular flex size-10 shrink-0 items-center justify-center rounded-sm text-on-band ring-1 ring-band-edge ring-inset ${BAND_FILL[place.band]}`}
        >
          #{place.rank}
          <span className="sr-only">, {bandName(place.band)}</span>
        </span>
      ) : (
        <span className="relative flex size-10 shrink-0 items-center justify-center overflow-hidden rounded-sm bg-raised">
          {place.photoUrl !== null ? (
            <Image
              src={place.photoUrl}
              alt=""
              fill
              sizes="40px"
              className="object-cover"
            />
          ) : (
            <Place
              aria-hidden
              strokeWidth={ICON_STROKE}
              className="size-5 text-glyph"
            />
          )}
        </span>
      )}
      <div
        data-slot="near-body"
        className="flex min-h-16 min-w-0 flex-1 items-center gap-1 self-stretch border-rule py-2 pr-3"
      >
        <div className="flex min-w-0 flex-1 flex-col">
          <PressLink
            href={`/places/${place.id}`}
            overlay
            aria-label={label}
            className="t-head truncate text-ink"
          >
            {place.name}
          </PressLink>
          <span className="t-cap tabular truncate text-ink-2">
            {kind.replace(/ · $/, "")}
            <span className={known ? undefined : "invisible"}>
              {kind !== "" && " · "}
              {distance}
            </span>
            {` · ${standing}`}
          </span>
        </div>
        <ChevronRight
          aria-hidden
          strokeWidth={ICON_STROKE}
          className="size-5 shrink-0 text-glyph"
        />
      </div>
    </div>
  );
}
