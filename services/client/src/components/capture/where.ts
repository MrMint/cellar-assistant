"use client";

import { usePathname } from "next/navigation";
import {
  type Context,
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  useSyncExternalStore,
} from "react";
import type { Client } from "urql";
import * as urql from "urql";
import { ActorErrorFieldsFragment } from "@/lib/api/errors";
import { graphql } from "@/lib/api/graphql";
import { now } from "@/lib/clock";
import { subscribeGeolocationCookie } from "@/lib/geo-cookie/client";
import {
  type CachedLocation,
  GEOLOCATION_COOKIE_NAME,
  parseGeolocationCookie,
} from "@/lib/geo-cookie/parse";
import { onceBackOnline } from "@/lib/pwa/connectivity";
import { homeCellarIdOf } from "./home-cellar";
import { CapturePlaceNameQuery } from "./queries";

/**
 * MC-where: where the viewer is, as far as the app can tell without asking.
 *
 * - **The cellar**: the one the route is in (`/cellars/<id>/…`), else the
 *   last cellar visited, remembered in this browser. Plus opens Add into it
 *   (J-25, WALK-8) and Home's where-block reads it (hometop). Only a cellar
 *   the viewer may add to (creator or co-owner) is ever remembered or read
 *   back (W1-3): a friend's cellar is never "where you are". The route
 *   cellar is still carried on Plus, so the add page can say it is not yours.
 * - **The place**: the one whose page this is (`/places/<id>`, V1-9), else a
 *   place picked in Home's where sheet within the last
 *   `PICK_TTL_MS` (H5-81), else one of the viewer's own places (one they have
 *   a row for — visited, saved, wanted — or added) within
 *   `WHERE_PLACE_WITHIN_METERS` of the position the geolocation cookie holds.
 *   The cookie is written by the map's location hook; this never asks for
 *   the position itself.
 *
 * All of it is one viewer's, so sign-out forgets it (`forgetWhere`, from the
 * purge in `lib/pwa/purge-caches.ts`).
 *
 * The pure rules are exported and tested as data (`place/where.test.ts`).
 */
export type Where = {
  cellarId?: string;
  place?: { id: string; name: string };
  /** `place` is the one whose own page this is (LB13), not a guess. */
  onPlacePage?: true;
};

/** How near one of your places has to be for you to be "at" it. */
export const WHERE_PLACE_WITHIN_METERS = 150;

/** The localStorage key holding the last cellar visited. */
export const LAST_CELLAR_KEY = "ca-where-last-cellar";

/** `/cellars/<id>` segments that are routes, not cellars. */
const NOT_A_CELLAR = new Set(["add", "all", "drink-soon"]);

/** The cellar a route is in: `/cellars/<id>` and anything under it. */
export const cellarIdFromPath = (
  pathname: string | null | undefined,
): string | undefined => {
  const id = /^\/cellars\/([^/?#]+)/.exec(pathname ?? "")?.[1];
  if (id === undefined || NOT_A_CELLAR.has(id)) return undefined;
  try {
    return decodeURIComponent(id);
  } catch {
    return undefined;
  }
};

const UUID = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

/** The place a route is in: `/places/<id>` and anything under it (V1-9). */
export const placeIdFromPath = (
  pathname: string | null | undefined,
): string | undefined => {
  const id = /^\/places\/([^/?#]+)/.exec(pathname ?? "")?.[1];
  return id !== undefined && UUID.test(id) ? id : undefined;
};

/** The value of one cookie in a `document.cookie` string. */
export const cookieValue = (
  cookie: string,
  name: string,
): string | undefined => {
  for (const part of cookie.split(";")) {
    const at = part.indexOf("=");
    if (at === -1) continue;
    if (part.slice(0, at).trim() === name) {
      try {
        return decodeURIComponent(part.slice(at + 1).trim());
      } catch {
        return undefined;
      }
    }
  }
  return undefined;
};

export type NearbyCandidate = {
  readonly id: string;
  readonly name: string;
  readonly distanceMeters: number;
  /** The viewer has a row for it (visited, saved, wanted) or added it. */
  readonly yours: boolean;
};

/** The nearest of your places within `within` metres, if any. */
export const nearestOwnPlace = (
  places: readonly NearbyCandidate[],
  within: number = WHERE_PLACE_WITHIN_METERS,
): { id: string; name: string } | undefined => {
  let best: NearbyCandidate | undefined;
  for (const place of places) {
    if (!place.yours || !Number.isFinite(place.distanceMeters)) continue;
    if (place.distanceMeters > within) continue;
    if (best === undefined || place.distanceMeters < best.distanceMeters) {
      best = place;
    }
  }
  return best === undefined ? undefined : { id: best.id, name: best.name };
};

type LngLat = { readonly lat: number; readonly lng: number };

const EARTH_METERS = 6_371_000;
const toRadians = (degrees: number) => (degrees * Math.PI) / 180;

/** Great-circle distance between two points, in metres. */
export const metersBetween = (a: LngLat, b: LngLat): number => {
  const dLat = toRadians(b.lat - a.lat);
  const dLng = toRadians(b.lng - a.lng);
  const h =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRadians(a.lat)) *
      Math.cos(toRadians(b.lat)) *
      Math.sin(dLng / 2) ** 2;
  return 2 * EARTH_METERS * Math.asin(Math.min(1, Math.sqrt(h)));
};

/**
 * A box `within` metres each side of a point (FI1-1): small enough that the
 * map never clusters it, unlike `nearbyPlaces`' 2 km browse of 8 features,
 * which folded the place you stand in into a bubble and dropped it.
 */
export const boundsAround = (
  at: LngLat,
  within: number = WHERE_PLACE_WITHIN_METERS,
): { west: number; south: number; east: number; north: number } => {
  const dLat = (within / EARTH_METERS) * (180 / Math.PI);
  const dLng = dLat / Math.max(0.01, Math.cos(toRadians(at.lat)));
  const clamp = (value: number, limit: number) =>
    Math.min(limit, Math.max(-limit, value));
  return {
    west: clamp(at.lng - dLng, 180),
    south: clamp(at.lat - dLat, 90),
    east: clamp(at.lng + dLng, 180),
    north: clamp(at.lat + dLat, 90),
  };
};

/** The places within `within` metres of a point, nearest first. */
export const placesWithin = <P extends { readonly location: LngLat }>(
  at: LngLat,
  places: readonly P[],
  within: number = WHERE_PLACE_WITHIN_METERS,
): (P & { distanceMeters: number })[] =>
  places
    .map((place) => ({
      ...place,
      distanceMeters: metersBetween(at, place.location),
    }))
    .filter((place) => place.distanceMeters <= within)
    .sort((a, b) => a.distanceMeters - b.distanceMeters);

/** MC-where: every place in a small box around you (`boundsAround`). */
export const WherePlacesHereQuery = graphql(
  `
  query WherePlacesHere($bounds: MapBoundsInput!, $limit: Int, $first: Int) {
    mapBrowse(bounds: $bounds, limit: $limit, first: $first) {
      __typename
      ... on MapEntryConnection {
        edges {
          node {
            __typename
            ... on MapPlace {
              id
              name
              location {
                lat
                lng
              }
            }
          }
        }
      }
      ...ActorErrorFields
    }
  }
`,
  [ActorErrorFieldsFragment],
);

/** Home's place block (Landing `bar`): its kind and city, and your rank for it. */
export const WherePlaceFactsQuery = graphql(
  `
  query WherePlaceFacts($id: ID!) {
    place(id: $id) {
      __typename
      ... on Place {
        id
        primaryCategory
        locality
      }
      ...ActorErrorFields
    }
    placeCard(id: $id) {
      __typename
      ... on PlaceCard {
        id
        yourRank {
          rank
        }
      }
      ...ActorErrorFields
    }
  }
`,
  [ActorErrorFieldsFragment],
);

/** MC-where: is this place yours (a row for it, or you added it)? */
export const WherePlaceMineQuery = graphql(
  `
  query WherePlaceMine($placeId: ID!) {
    me {
      id
    }
    place(id: $placeId) {
      __typename
      ... on Place {
        id
        createdById
        primaryCategory
        myInteraction {
          __typename
          id
        }
      }
      ...ActorErrorFields
    }
  }
`,
  [ActorErrorFieldsFragment],
);

/**
 * The route cellar wins; else the last one visited, if the viewer may still
 * add to it. Until the writable set is known (`null`) the last one is not
 * trusted: it may be another account's, or a friend's.
 */
export const whereCellar = (
  pathname: string | null | undefined,
  lastVisited: string | null | undefined,
  writable: ReadonlySet<string> | null,
): string | undefined => {
  const route = cellarIdFromPath(pathname);
  if (route !== undefined) return route;
  if (lastVisited == null || writable === null) return undefined;
  return writable.has(lastVisited) ? lastVisited : undefined;
};

// --- the viewer's own cellars ------------------------------------------------

/** One cellar the viewer may add to, as the where sheet draws it. */
export type WhereCellar = {
  readonly id: string;
  readonly name: string;
  /** Bottles still in it (D13). */
  readonly itemCount: number;
  /** "bottles" or "bags": what the count line calls them. */
  readonly noun: "bottles" | "bags";
  /** The other people who keep it with the viewer, by display name. */
  readonly with: readonly string[];
  /** The viewer's home cellar (`writableCellars` says which). */
  readonly home: boolean;
  /**
   * Where the cellar is (`Cellar.place`, H5-186): Home's "Near <cellar>"
   * reads around it when you share no location (F-59). Null when unset or
   * not yours to see; absent where nothing read it.
   */
  readonly place?: WhereCellarPlace | null;
};

/** A cellar's place, as Near reads it. */
export type WhereCellarPlace = {
  readonly id: string;
  readonly name: string;
  readonly location: { readonly lat: number; readonly lng: number };
};

export type WhereCellarNode = {
  readonly id: string;
  readonly name: string;
  readonly createdAt: string;
  readonly createdById: string;
  readonly coOwnerIds: readonly string[];
  readonly itemCount: number;
  readonly itemCounts: Readonly<
    Record<"wine" | "beer" | "spirit" | "coffee" | "tea" | "sake", number>
  >;
  readonly createdBy?: {
    readonly id: string;
    readonly displayName: string;
  } | null;
  readonly coOwners?: readonly {
    readonly id: string;
    readonly displayName: string;
  }[];
  readonly place?: WhereCellarPlace | null;
};

const BAGGED = new Set(["coffee", "tea"]);

/** Landing where-sheet's noun: only coffee and tea are bags, else bottles (L8). */
export const cellarNoun = (
  counts: WhereCellarNode["itemCounts"],
): WhereCellar["noun"] => {
  const kinds = Object.entries(counts)
    .filter(([, count]) => count > 0)
    .map(([kind]) => kind);
  if (kinds.length > 0 && kinds.every((kind) => BAGGED.has(kind))) {
    return "bags";
  }
  return "bottles";
};

/**
 * The cellars the viewer may add to (creator or co-owner), with who else
 * keeps each and which is their home cellar: the oldest one they created
 * that holds anything, else the oldest one they created.
 * Anything else `myCellars` returns (a friend's, a public one) is dropped.
 */
export const writableCellars = (
  nodes: readonly WhereCellarNode[],
  viewerId: string | null | undefined,
): WhereCellar[] => {
  if (viewerId == null) return [];
  const mine = nodes.filter(
    (node) =>
      node.createdById === viewerId || node.coOwnerIds.includes(viewerId),
  );
  const homeId = homeCellarIdOf(mine, viewerId);
  return mine.map((node) => {
    const people = [
      ...(node.createdBy == null ? [] : [node.createdBy]),
      ...(node.coOwners ?? []),
    ];
    const seen = new Set<string>([viewerId]);
    const others: string[] = [];
    for (const person of people) {
      if (seen.has(person.id)) continue;
      seen.add(person.id);
      others.push(person.displayName);
    }
    return {
      id: node.id,
      name: node.name,
      itemCount: node.itemCount,
      noun: cellarNoun(node.itemCounts),
      with: others,
      home: node.id === homeId,
      place: node.place ?? null,
    };
  });
};

/** The viewer's cellars, for MC-where and Home's where sheet. */
export const WhereCellarsQuery = graphql(
  `
  query WhereCellars {
    me {
      id
    }
    myCellars(first: 100) {
      __typename
      ... on CellarConnection {
        edges {
          node {
            __typename
            id
            name
            createdAt
            createdById
            coOwnerIds
            itemCount
            itemCounts {
              wine
              beer
              spirit
              coffee
              tea
              sake
            }
            createdBy {
              id
              displayName
            }
            coOwners(first: 20) {
              edges {
                node {
                  id
                  displayName
                }
              }
            }
            place {
              id
              name
              location {
                lat
                lng
              }
            }
          }
        }
      }
      ...ActorErrorFields
    }
  }
`,
  [ActorErrorFieldsFragment],
);

/**
 * Plus's href: Add, carrying where you are as `?cellar=` (and `&place=`, with
 * `&at=page` from that place's own page).
 * The add page checks the cellar against the ones you can add to.
 */
export const captureHrefFor = (where: Where, base = "/add"): string => {
  const params = new URLSearchParams();
  if (where.cellarId !== undefined) params.set("cellar", where.cellarId);
  if (where.place !== undefined) {
    params.set("place", where.place.id);
    if (where.onPlacePage === true) params.set("at", "page");
  }
  const query = params.toString();
  return query === "" ? base : `${base}?${query}`;
};

// --- the browser's side ---------------------------------------------------

export type WhereStorage = Pick<Storage, "getItem" | "setItem" | "removeItem">;

const browserStorage = (): WhereStorage | null => {
  try {
    return globalThis.localStorage ?? null;
  } catch {
    return null;
  }
};

/**
 * CAPTURE-35: the last cellar counts for the current visit only. This stamp
 * lives in sessionStorage, so it goes with the tab or the app; without it, a
 * cellar looked at days ago would be where ＋ files a bottle today.
 */
const VISIT_KEY = "ca-where-visit";

const visitStorage = (): WhereStorage | null => {
  try {
    return globalThis.sessionStorage ?? null;
  } catch {
    return null;
  }
};

const lastCellarListeners = new Set<() => void>();

export const readLastCellar = (
  storage: WhereStorage | null = browserStorage(),
): string | null => {
  try {
    return storage?.getItem(LAST_CELLAR_KEY) ?? null;
  } catch {
    return null;
  }
};

export const rememberLastCellar = (
  cellarId: string,
  storage: WhereStorage | null = browserStorage(),
): void => {
  try {
    if (storage === null) return;
    const visit = visitStorage();
    if (
      storage.getItem(LAST_CELLAR_KEY) === cellarId &&
      visit?.getItem(VISIT_KEY) === "1"
    ) {
      return;
    }
    storage.setItem(LAST_CELLAR_KEY, cellarId);
    visit?.setItem(VISIT_KEY, "1");
  } catch {
    return;
  }
  lastCellarListeners.forEach((listener) => {
    listener();
  });
};

const subscribeLastCellar = (listener: () => void) => {
  lastCellarListeners.add(listener);
  return () => {
    lastCellarListeners.delete(listener);
  };
};

// --- the where sheet's pick ---------------------------------------------------

/** What Home's where sheet remembers, with when it was picked (ms). */
export type WherePick =
  | { readonly kind: "cellar"; readonly id: string; readonly at: number }
  | {
      readonly kind: "place";
      readonly id: string;
      readonly name: string;
      readonly at: number;
    }
  /** "Not at a place" (V3-5): the location guess stays quiet while it counts. */
  | { readonly kind: "none"; readonly at: number };

/** How long a pick outweighs the app's own guess. */
export const PICK_TTL_MS = 3 * 60 * 60 * 1000;

/** The localStorage key holding the sheet's last pick. */
export const WHERE_PICK_KEY = "ca-home-where-pick";

/** A stored pick, or undefined when absent, unreadable or stale. */
export const parseWherePick = (
  raw: string | null | undefined,
  at: number,
): WherePick | undefined => {
  if (raw == null || raw === "") return undefined;
  let value: unknown;
  try {
    value = JSON.parse(raw);
  } catch {
    return undefined;
  }
  if (typeof value !== "object" || value === null) return undefined;
  const pick = value as Record<string, unknown>;
  if (typeof pick.at !== "number" || !Number.isFinite(pick.at)) {
    return undefined;
  }
  if (pick.at > at || at - pick.at > PICK_TTL_MS) return undefined;
  if (pick.kind === "none") return { kind: "none", at: pick.at };
  if (typeof pick.id !== "string" || pick.id === "") return undefined;
  if (pick.kind === "cellar") {
    return { kind: "cellar", id: pick.id, at: pick.at };
  }
  if (pick.kind === "place" && typeof pick.name === "string") {
    return { kind: "place", id: pick.id, name: pick.name, at: pick.at };
  }
  return undefined;
};

export const readWherePickRaw = (
  storage: WhereStorage | null = browserStorage(),
): string | null => {
  try {
    return storage?.getItem(WHERE_PICK_KEY) ?? null;
  } catch {
    return null;
  }
};

/**
 * Keep the where sheet's pick (H5-81: MC-where's setter). A place pick is
 * where ＋ files next (`?place=`); a cellar pick also becomes the last
 * cellar visited, so ＋ takes its "Into …" from it.
 */
export const rememberWherePick = (
  pick: WherePick,
  storage: WhereStorage | null = browserStorage(),
): void => {
  if (pick.kind === "cellar") rememberLastCellar(pick.id, storage);
  try {
    storage?.setItem(WHERE_PICK_KEY, JSON.stringify(pick));
  } catch {
    // Private mode: the pick lasts as long as the page.
  }
  lastCellarListeners.forEach((listener) => {
    listener();
  });
};

/**
 * Forget where this viewer was: the last cellar and the sheet's pick
 * (C-6). Sign-out's purge calls it. Never throws.
 */
export const forgetWhere = (
  storage: WhereStorage | null = browserStorage(),
): void => {
  if (storage === null) return;
  for (const key of [LAST_CELLAR_KEY, WHERE_PICK_KEY]) {
    try {
      storage.removeItem(key);
    } catch {
      // Blocked storage holds nothing to forget.
    }
  }
  lastCellarListeners.forEach((listener) => {
    listener();
  });
};

/**
 * urql's context, read off the module namespace: a test that mocks `urql`
 * without `Context` then gets a stand-in with no client, not an import
 * error for every module that draws ＋.
 */
const NoUrql = createContext<Partial<Client>>({});
export const UrqlContext: Context<Partial<Client>> =
  (urql as { Context?: Context<Partial<Client>> }).Context ?? NoUrql;

const onServer = (): null => null;
/**
 * The cellar last visited or picked in this visit; on a new one, only a pick
 * from the where sheet that still counts (`PICK_TTL_MS`).
 */
export const lastCellarNow = (): string | null => {
  if (visitStorage()?.getItem(VISIT_KEY) === "1") return readLastCellar();
  const pick = wherePickOf(readWherePickRaw());
  return pick?.kind === "cellar" ? pick.id : null;
};

const readCookieLocation = (): string | null =>
  typeof document === "undefined"
    ? null
    : (cookieValue(document.cookie, GEOLOCATION_COOKIE_NAME) ?? null);

/**
 * Where the location cookie says the viewer is, and again each time the live
 * location rewrites it (VL-1). Settles after mount.
 */
export function useCookieLocation(): CachedLocation | null {
  const cookie = useSyncExternalStore(
    subscribeGeolocationCookie,
    readCookieLocation,
    onServer,
  );
  return useMemo(() => parseGeolocationCookie(cookie ?? undefined), [cookie]);
}

/**
 * Enough features that a 150 m box is never clustered: `mapBrowse` folds
 * places into cluster bubbles once a box holds more than `limit`.
 */
const HERE_LIMIT = 50;

/** How many of the nearest places are checked for being yours. */
const HERE_CHECKS = 3;

const pickRawNow = (): string | null => readWherePickRaw();

/**
 * F-206: the pick a snapshot holds, reading the clock only when there is one.
 * The server's snapshot is null, and a clock read there leaves a prerender
 * hole under Cache Components (at Add, in the rail and the tab bar).
 */
export const wherePickOf = (
  raw: string | null | undefined,
  clock: () => number = now,
): WherePick | undefined =>
  raw == null || raw === "" ? undefined : parseWherePick(raw, clock());

/**
 * The sheet's fresh pick, if any. Settles after mount. Its age is checked
 * again each time what reads it is shown (＋ stays mounted between visits)
 * or the app comes back to the front.
 */
export function useWherePick(): WherePick | undefined {
  const raw = useSyncExternalStore(subscribeLastCellar, pickRawNow, onServer);
  const [over, setOver] = useState<string | null>(null);
  useEffect(() => {
    const check = () => {
      if (raw !== null && wherePickOf(raw) === undefined) setOver(raw);
    };
    check();
    document.addEventListener("visibilitychange", check);
    return () => document.removeEventListener("visibilitychange", check);
  }, [raw]);
  return useMemo(
    () => (raw === over ? undefined : wherePickOf(raw)),
    [raw, over],
  );
}

/** A weak signal never says it is back: a failed read asks again by then. */
const ASK_AGAIN_MS = 15_000;

/**
 * Calls `again` once: when the connection is back, or after
 * {@link ASK_AGAIN_MS}. Returns what calls it off.
 */
export const askAgain = (again: () => void): (() => void) => {
  let stop = () => {};
  const go = () => {
    stop();
    again();
  };
  const timer = setTimeout(go, ASK_AGAIN_MS);
  const offline = onceBackOnline(window, go);
  stop = () => {
    clearTimeout(timer);
    offline();
  };
  return stop;
};

/** A cellar list with no answer by then has failed. */
const NO_ANSWER_MS = 15_000;

export type WhereCellarsRead = {
  readonly cellars: WhereCellar[] | null;
  /** The last read failed, or never answered: an empty list means nothing. */
  readonly failed: boolean;
  /** Asks again now. */
  readonly retry: () => void;
};

/**
 * The viewer's cellars they may add to, read through the client directly
 * (see `useWhere`). `null` until the read answers; empty while it fails (it
 * is asked again, {@link askAgain}) or when there is no client.
 */
export const useWhereCellars = (): WhereCellar[] | null =>
  useWhereCellarsRead().cellars;

/** {@link useWhereCellars}, for who has to tell a failed read from no cellar. */
export function useWhereCellarsRead(): WhereCellarsRead {
  const client = useContext(UrqlContext);
  const [cellars, setCellars] = useState<WhereCellar[] | null>(null);
  const [isFailed, setFailed] = useState(false);
  const [tries, setTries] = useState(0);
  // biome-ignore lint/correctness/useExhaustiveDependencies: `tries` asks again.
  useEffect(() => {
    // No client (tests, the kit gallery): no cellars, rather than waiting.
    if (typeof client.query !== "function") {
      setCellars([]);
      return;
    }
    let live = true;
    let stop = () => {};
    const failed = () => {
      if (!live) return;
      setFailed(true);
      setCellars((was) => (was?.length === 0 ? was : []));
      stop = askAgain(() => setTries((n) => n + 1));
    };
    // Torn down, or asking again would only join the read that hangs.
    const giveUp = setTimeout(() => {
      const request = urql.createRequest(WhereCellarsQuery, {});
      const teardown = client.createRequestOperation?.("teardown", request);
      if (teardown !== undefined) client.reexecuteOperation?.(teardown);
      failed();
    }, NO_ANSWER_MS);
    client
      .query(WhereCellarsQuery, {})
      .toPromise()
      .then(({ data, error }) => {
        clearTimeout(giveUp);
        if (!live) return;
        const connection = data?.myCellars;
        if (connection == null && error !== undefined) {
          failed();
          return;
        }
        if (connection?.__typename !== "CellarConnection") {
          // A failed read trusts no cellar: none is "where you are".
          setFailed(true);
          setCellars([]);
          return;
        }
        setFailed(false);
        setCellars(
          writableCellars(
            connection.edges.map(({ node }) => ({
              ...node,
              coOwners: node.coOwners.edges.map((edge) => edge.node),
            })),
            data?.me?.id,
          ),
        );
      })
      .catch(failed);
    return () => {
      live = false;
      clearTimeout(giveUp);
      stop();
    };
  }, [client, tries]);
  const retry = useCallback(() => {
    setFailed(false);
    // Not known again: empty and not failed would read as no cellar.
    setCellars((was) => (was?.length === 0 ? null : was));
    setTries((n) => n + 1);
  }, []);
  return { cellars, failed: isFailed, retry };
}

/**
 * MC-where's hook. Settles after mount (the last cellar and the cookie live
 * in this browser), so the server render and the first client render agree.
 * Visiting a cellar route the viewer may add to remembers it as the last one.
 */
export const useWhere = (): Where => useWhereOf(useWhereCellars());

/**
 * {@link useWhere} over a list its caller has read, so both answer at once
 * and trying again asks for both (R-589).
 */
export function useWhereOf(cellars: readonly WhereCellar[] | null): Where {
  const pathname = usePathname();
  const routeCellar = cellarIdFromPath(pathname);
  const writable = useMemo(
    () =>
      cellars === null ? null : new Set(cellars.map((cellar) => cellar.id)),
    [cellars],
  );
  useEffect(() => {
    if (routeCellar !== undefined && writable?.has(routeCellar) === true) {
      rememberLastCellar(routeCellar);
    }
  }, [routeCellar, writable]);

  const lastCellar = useSyncExternalStore(
    subscribeLastCellar,
    lastCellarNow,
    onServer,
  );
  const pick = useWherePick();
  const location = useCookieLocation();
  // Read through the client directly, not `useQuery`: the shell renders
  // Plus in trees with no urql provider (tests, the kit gallery), where
  // there is simply no place.
  const client = useContext(UrqlContext);
  const [guess, setNearby] = useState<
    NonNullable<Where["place"]> & { readonly location: LngLat }
  >();
  const nearby = pick?.kind === "none" ? undefined : guess;
  useEffect(() => {
    if (location === null || typeof client.query !== "function") {
      setNearby(undefined);
      return;
    }
    const query = client.query.bind(client);
    let live = true;
    const here = { lat: location.latitude, lng: location.longitude };
    // A few steps keep the place while they are read; leaving it does not.
    setNearby((was) =>
      was !== undefined &&
      metersBetween(was.location, here) <= WHERE_PLACE_WITHIN_METERS
        ? was
        : undefined,
    );
    (async () => {
      const browse = await query(WherePlacesHereQuery, {
        bounds: boundsAround(here),
        limit: HERE_LIMIT,
        first: HERE_LIMIT,
      }).toPromise();
      const connection = browse.data?.mapBrowse;
      if (connection?.__typename !== "MapEntryConnection") return;
      const near = placesWithin(
        here,
        connection.edges.flatMap(({ node }) =>
          node.__typename === "MapPlace" && node.location != null
            ? [{ id: node.id, name: node.name, location: node.location }]
            : [],
        ),
      ).slice(0, HERE_CHECKS);
      // The browse says nothing of who has been there: ask the nearest few.
      const candidates = await Promise.all(
        near.map(async (place): Promise<NearbyCandidate> => {
          const { data } = await query(WherePlaceMineQuery, {
            placeId: place.id,
          }).toPromise();
          const node = data?.place;
          return {
            id: place.id,
            name: place.name,
            distanceMeters: place.distanceMeters,
            yours:
              node?.__typename === "Place" &&
              (node.myInteraction != null ||
                (node.createdById != null &&
                  node.createdById === data?.me?.id)),
          };
        }),
      );
      if (!live) return;
      const own = nearestOwnPlace(candidates);
      const at = near.find((place) => place.id === own?.id)?.location;
      setNearby(
        own === undefined || at === undefined
          ? undefined
          : { ...own, location: at },
      );
    })().catch(() => undefined);
    return () => {
      live = false;
    };
  }, [client, location]);

  // V1-9: on a place's own page, that place, by name once it is read. Until
  // then (or if it isn't the viewer's to see) no place, never another one.
  const routePlace = placeIdFromPath(pathname);
  const [here, setHere] = useState<Where["place"]>();
  useEffect(() => {
    if (routePlace === undefined || typeof client.query !== "function") return;
    let live = true;
    client
      .query(CapturePlaceNameQuery, { placeId: routePlace })
      .toPromise()
      .then(({ data }) => {
        const place = data?.place;
        if (live && place?.__typename === "Place") {
          setHere({ id: routePlace, name: place.name });
        }
      })
      .catch(() => undefined);
    return () => {
      live = false;
    };
  }, [client, routePlace]);

  const cellarId = whereCellar(pathname, lastCellar, writable);
  const picked =
    pick?.kind === "place" ? { id: pick.id, name: pick.name } : undefined;
  const place =
    routePlace === undefined
      ? (picked ?? nearby)
      : here?.id === routePlace
        ? here
        : undefined;
  const onPage = routePlace !== undefined;
  const placeId = place?.id;
  const placeName = place?.name;
  return useMemo(
    () => ({
      ...(cellarId === undefined ? {} : { cellarId }),
      ...(placeId === undefined || placeName === undefined
        ? {}
        : {
            place: { id: placeId, name: placeName },
            ...(onPage ? { onPlacePage: true as const } : {}),
          }),
    }),
    [cellarId, placeId, placeName, onPage],
  );
}
