"use client";

import { usePathname } from "next/navigation";
import {
  useContext,
  useEffect,
  useMemo,
  useState,
  useSyncExternalStore,
} from "react";
import { type Client, Context as UrqlContext } from "urql";
import { graphql } from "@/lib/api/graphql";
import {
  GEOLOCATION_COOKIE_NAME,
  parseGeolocationCookie,
} from "@/lib/geo-cookie/parse";

/**
 * MC-where: where the viewer is, as far as the app can tell without asking.
 *
 * - **The cellar**: the one the route is in (`/cellars/<id>/…`), else the
 *   last cellar visited, remembered in this browser. Plus opens Add into it
 *   (J-25, WALK-8) and Home's where-block reads it (hometop). Whether the
 *   viewer may add to it is the add page's call: it checks the id against
 *   the cellars they can add to and ignores any other.
 * - **The place**: one of the viewer's own places (one they have a row for —
 *   visited, saved, wanted — or added) within `WHERE_PLACE_WITHIN_METERS` of
 *   the position the geolocation cookie holds. The cookie is written by the
 *   map's location hook; this never asks for the position itself.
 *
 * The pure rules are exported and tested as data (`place/where.test.ts`).
 */
export type Where = {
  cellarId?: string;
  place?: { id: string; name: string };
};

/** How near one of your places has to be for you to be "at" it. */
export const WHERE_PLACE_WITHIN_METERS = 150;

/** The localStorage key holding the last cellar visited. */
export const LAST_CELLAR_KEY = "ca-where-last-cellar";

/** `/cellars/<id>` segments that are routes, not cellars. */
const NOT_A_CELLAR = new Set(["add"]);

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

/** The route cellar wins; else the last one visited. */
export const whereCellar = (
  pathname: string | null | undefined,
  lastVisited: string | null | undefined,
): string | undefined => cellarIdFromPath(pathname) ?? lastVisited ?? undefined;

/**
 * Plus's href: Add, carrying where you are as `?cellar=` (and `&place=`).
 * The add page checks the cellar against the ones you can add to.
 */
export const captureHrefFor = (where: Where, base = "/add"): string => {
  const params = new URLSearchParams();
  if (where.cellarId !== undefined) params.set("cellar", where.cellarId);
  if (where.place !== undefined) params.set("place", where.place.id);
  const query = params.toString();
  return query === "" ? base : `${base}?${query}`;
};

// --- the browser's side ---------------------------------------------------

export type WhereStorage = Pick<Storage, "getItem" | "setItem">;

const browserStorage = (): WhereStorage | null => {
  try {
    return typeof window === "undefined" ? null : window.localStorage;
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
    if (storage === null || storage.getItem(LAST_CELLAR_KEY) === cellarId) {
      return;
    }
    storage.setItem(LAST_CELLAR_KEY, cellarId);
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

const noSubscribe = () => () => {};
const onServer = (): null => null;
const lastCellarNow = (): string | null => readLastCellar();

const readCookieLocation = (): string | null =>
  typeof document === "undefined"
    ? null
    : (cookieValue(document.cookie, GEOLOCATION_COOKIE_NAME) ?? null);

/** Few: only the nearest one within 150 m is ever used. */
const NEARBY_LIMIT = 8;

export const WhereNearbyPlacesQuery = graphql(`
  query WhereNearbyPlaces($location: LngLatInput!, $limit: Int!) {
    me {
      __typename
      id
      nearbyPlaces(location: $location, limit: $limit, first: $limit) {
        edges {
          node {
            __typename
            distanceMeters
            place {
              __typename
              id
              name
              createdById
              myInteraction {
                __typename
                id
              }
            }
          }
        }
      }
    }
  }
`);

/**
 * MC-where's hook. Settles after mount (the last cellar and the cookie live
 * in this browser), so the server render and the first client render agree.
 * Visiting a cellar route remembers it as the last one.
 */
export function useWhere(): Where {
  const pathname = usePathname();
  const routeCellar = cellarIdFromPath(pathname);
  useEffect(() => {
    if (routeCellar !== undefined) rememberLastCellar(routeCellar);
  }, [routeCellar]);

  const lastCellar = useSyncExternalStore(
    subscribeLastCellar,
    lastCellarNow,
    onServer,
  );
  // The cookie changes only with the map's location watch; read per render.
  const cookie = useSyncExternalStore(
    noSubscribe,
    readCookieLocation,
    onServer,
  );
  const location = useMemo(
    () => parseGeolocationCookie(cookie ?? undefined),
    [cookie],
  );
  // Read through the client directly, not `useQuery`: the shell renders
  // Plus in trees with no urql provider (tests, the kit gallery), where
  // there is simply no place.
  const client = useContext(UrqlContext) as Partial<Client>;
  const [place, setPlace] = useState<Where["place"]>();
  useEffect(() => {
    setPlace(undefined);
    if (location === null || typeof client.query !== "function") return;
    let live = true;
    client
      .query(WhereNearbyPlacesQuery, {
        location: { lat: location.latitude, lng: location.longitude },
        limit: NEARBY_LIMIT,
      })
      .toPromise()
      .then(({ data }) => {
        const me = data?.me;
        if (!live || me == null) return;
        setPlace(
          nearestOwnPlace(
            me.nearbyPlaces.edges.map(({ node }) => ({
              id: node.place.id,
              name: node.place.name,
              distanceMeters: node.distanceMeters,
              yours:
                node.place.myInteraction != null ||
                (node.place.createdById != null &&
                  node.place.createdById === me.id),
            })),
          ),
        );
      })
      .catch(() => undefined);
    return () => {
      live = false;
    };
  }, [client, location]);

  const cellarId = whereCellar(pathname, lastCellar);
  return useMemo(
    () => ({
      ...(cellarId === undefined ? {} : { cellarId }),
      ...(place === undefined ? {} : { place }),
    }),
    [cellarId, place],
  );
}
