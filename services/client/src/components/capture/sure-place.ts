"use client";

import { PLACE_CATEGORY_TIERS } from "@cellar-assistant/contracts/place-categories";
import { useContext, useEffect, useMemo, useState } from "react";
import type { Client } from "urql";
import {
  AT_PLACE_METRES,
  metresBetween,
  placeYouAreAt,
} from "@/components/home/landing";
import { useGeolocation } from "@/components/map/hooks/useGeolocation";
import { now } from "@/lib/clock";
import {
  askAgain,
  boundsAround,
  UrqlContext,
  useWhereCellars,
  useWherePick,
  type WhereCellar,
  WherePlaceMineQuery,
  WherePlacesHereQuery,
} from "./where";

/**
 * Check-in-from-add: the place ＋ is truly sure you are at. Label only: its
 * title names it, the check-in sheet has it filled in, and at a bar a sure
 * match waits for Check in or Add. Menu keeps `useWhere`'s wider guess.
 *
 * Sure is one of three:
 * - ＋ was pressed on that place's own page (LB13), or Home's "Rate a drink
 *   here" named it (LB30);
 * - it was picked by hand in Home's where sheet, and the pick still counts;
 * - a position read in this visit, good to 50 m, is within 25 m of a place
 *   of yours, none of your cellars is that near too, and nothing else was
 *   picked by hand.
 *
 * It never asks for the location (LB14): `useGeolocation` watches only when
 * it was allowed before.
 */
export type SurePlace = {
  readonly id: string;
  readonly name: string;
  /** Its kind is one you drink at: a sure match waits there. */
  readonly waits: boolean;
};

/**
 * Where a drink is drunk, not taken home: the venues a place can be filed
 * under, and what Google and Overture call the same ones. A shop, or no
 * kind, lands.
 */
export const WAITING_KINDS: ReadonlySet<string> = new Set([
  ...PLACE_CATEGORY_TIERS.venues,
  "brewpub",
  "speakeasy",
  "night_club",
  "bistro",
  "brasserie",
  "pizzeria",
]);

export const waitsAt = (kind: string | null | undefined): boolean => {
  if (kind == null) return false;
  const slug = kind.toLowerCase();
  // `espresso_bar`, `italian_restaurant`: the providers' longer names.
  return WAITING_KINDS.has(slug) || /_(bar|restaurant)$/.test(slug);
};

/** A position older than this when ＋ opened isn't this visit's. */
export const FRESH_MS = 2 * 60 * 1000;

/** A position less exact than this names no place. */
export const SURE_ACCURACY_METRES = 50;

export type Fix = {
  readonly latitude: number;
  readonly longitude: number;
  readonly accuracy?: number | null;
  readonly at?: number;
};

type LngLat = { readonly lat: number; readonly lng: number };

/** Where you are, when the position is fresh and exact enough; else null. */
export const sureFix = (fix: Fix | null, openedAt: number): LngLat | null =>
  fix === null ||
  fix.at === undefined ||
  fix.at < openedAt - FRESH_MS ||
  fix.accuracy == null ||
  fix.accuracy > SURE_ACCURACY_METRES
    ? null
    : { lat: fix.latitude, lng: fix.longitude };

/** One of your cellars is this near: you may as well be at home. */
export const cellarHere = (
  here: LngLat,
  cellars: readonly Pick<WhereCellar, "place">[],
): boolean =>
  cellars.some(
    ({ place }) =>
      place != null && metresBetween(here, place.location) <= AT_PLACE_METRES,
  );

type Named = { readonly id: string; readonly name: string };

/** How many of the nearest places are checked for being yours. */
const CHECKS = 3;

/** Two positions this near are one spot: a still phone's fixes wander. */
const SAME_SPOT_METRES = 10;

type NearPlace = SurePlace & {
  readonly coordinates: readonly [number, number];
};

/** The places of yours around `spot`. Throws when a read gets no answer. */
const yoursNear = async (
  query: Client["query"],
  spot: LngLat,
): Promise<readonly NearPlace[]> => {
  const { data, error } = await query(WherePlacesHereQuery, {
    bounds: boundsAround(spot, AT_PLACE_METRES + SAME_SPOT_METRES),
    limit: 50,
    first: 50,
  }).toPromise();
  if (data?.mapBrowse == null && error !== undefined) throw error;
  if (data?.mapBrowse?.__typename !== "MapEntryConnection") return [];
  const near = data.mapBrowse.edges
    .flatMap(({ node }) =>
      node.__typename === "MapPlace" && node.location != null
        ? [{ id: node.id, name: node.name, location: node.location }]
        : [],
    )
    .sort(
      (a, b) =>
        metresBetween(spot, a.location) - metresBetween(spot, b.location),
    )
    .slice(0, CHECKS);
  const yours = await Promise.all(
    near.map(async ({ id, name, location }): Promise<NearPlace[]> => {
      const answer = await query(WherePlaceMineQuery, {
        placeId: id,
      }).toPromise();
      const node = answer.data?.place;
      if (node == null && answer.error !== undefined) throw answer.error;
      if (
        node?.__typename !== "Place" ||
        (node.myInteraction == null &&
          (node.createdById == null ||
            node.createdById !== answer.data?.me?.id))
      ) {
        return [];
      }
      return [
        {
          id,
          name,
          waits: waitsAt(node.primaryCategory),
          coordinates: [location.lng, location.lat],
        },
      ];
    }),
  );
  return yours.flat();
};

/**
 * The place ＋ names on Label. `page` is the place whose own page ＋ was
 * pressed on.
 */
export function useSurePlace({
  page,
  enabled = true,
}: {
  page?: Named;
  enabled?: boolean;
}): SurePlace | undefined {
  const client = useContext(UrqlContext);
  const pick = useWherePick();
  const cellars = useWhereCellars();
  const { location } = useGeolocation();
  const [openedAt, setOpenedAt] = useState<number | null>(null);
  useEffect(() => setOpenedAt(now()), []);

  const pickedId = page?.id ?? (pick?.kind === "place" ? pick.id : undefined);
  const pickedName =
    page?.name ?? (pick?.kind === "place" ? pick.name : undefined);
  // Each failed read asks again (`askAgain`).
  const [tries, setTries] = useState(0);

  // Named by hand: only its kind has to be read.
  const [kindOf, setKindOf] = useState<{ id: string; waits: boolean }>();
  // biome-ignore lint/correctness/useExhaustiveDependencies: `tries` asks again.
  useEffect(() => {
    if (!enabled || pickedId === undefined) return;
    if (typeof client.query !== "function") return;
    let live = true;
    let stop = () => {};
    client
      .query(WherePlaceMineQuery, { placeId: pickedId })
      .toPromise()
      .then(({ data, error }) => {
        if (!live) return;
        if (data?.place == null && error !== undefined) {
          stop = askAgain(() => setTries((n) => n + 1));
          return;
        }
        if (data?.place?.__typename !== "Place") return;
        setKindOf({ id: pickedId, waits: waitsAt(data.place.primaryCategory) });
      })
      .catch(() => undefined);
    return () => {
      live = false;
      stop();
    };
  }, [client, enabled, pickedId, tries]);

  // Any pick by hand outweighs a guess, for as long as it lasts: a cellar's
  // and "Not at a place" name no place.
  const guesses = enabled && pickedId === undefined && pick === undefined;
  const fix = openedAt === null ? null : sureFix(location, openedAt);
  const lat = fix?.lat;
  const lng = fix?.lng;
  const here = useMemo(
    () => (lat === undefined || lng === undefined ? null : { lat, lng }),
    [lat, lng],
  );
  const asks =
    guesses && here !== null && cellars !== null && !cellarHere(here, cellars);
  /** Where the places near were asked for: a fix as good as there keeps it. */
  const [spot, setSpot] = useState<LngLat | null>(null);
  useEffect(() => {
    if (here === null) return;
    setSpot((was) =>
      was !== null && metresBetween(was, here) <= SAME_SPOT_METRES ? was : here,
    );
  }, [here]);
  const [yours, setYours] = useState<readonly NearPlace[]>([]);
  // biome-ignore lint/correctness/useExhaustiveDependencies: `tries` asks again.
  useEffect(() => {
    if (!asks || spot === null || typeof client.query !== "function") return;
    const query = client.query.bind(client);
    let live = true;
    let stop = () => {};
    yoursNear(query, spot)
      .then((found) => {
        if (live) setYours(found);
      })
      .catch(() => {
        if (live) stop = askAgain(() => setTries((n) => n + 1));
      });
    return () => {
      live = false;
      stop();
    };
  }, [client, asks, spot, tries]);

  // Measured from where you are now, whichever spot they were read for: a
  // step keeps the place while it is read again, and leaving it does not.
  const guessed =
    asks && here !== null ? placeYouAreAt(yours, here)?.place : undefined;
  const id = enabled ? (pickedId ?? guessed?.id) : undefined;
  const name = pickedId === undefined ? guessed?.name : pickedName;
  const waits =
    pickedId === undefined
      ? (guessed?.waits ?? false)
      : kindOf?.id === pickedId && kindOf.waits;
  return useMemo(
    () =>
      id === undefined || name === undefined ? undefined : { id, name, waits },
    [id, name, waits],
  );
}

/**
 * {@link useSurePlace} for a surface that is mounted long before it opens
 * (the desktop dialog): drawn only while it is open, so nothing watches the
 * position behind it.
 */
export function SurePlaceProbe({
  page,
  onPlace,
}: {
  page?: Named;
  onPlace: (place: SurePlace | undefined) => void;
}) {
  const place = useSurePlace(page === undefined ? {} : { page });
  useEffect(() => onPlace(place), [onPlace, place]);
  useEffect(() => () => onPlace(undefined), [onPlace]);
  return null;
}
