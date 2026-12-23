"use client";

import { PLACE_CATEGORY_TIERS } from "@cellar-assistant/contracts/place-categories";
import { useContext, useEffect, useMemo, useState } from "react";
import {
  AT_PLACE_METRES,
  metresBetween,
  placeYouAreAt,
} from "@/components/home/landing";
import { useGeolocation } from "@/components/map/hooks/useGeolocation";
import { now } from "@/lib/clock";
import {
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
 * - ＋ was pressed on that place's own page (LB13);
 * - it was picked by hand in Home's where sheet, and the pick still counts;
 * - a position read in this visit, good to 50 m, is within 25 m of a place
 *   of yours, and none of your cellars is that near too.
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
  const [found, setFound] = useState<
    (SurePlace & { readonly location?: LngLat }) | undefined
  >();

  // Named by hand: only its kind has to be read.
  useEffect(() => {
    if (!enabled || pickedId === undefined || pickedName === undefined) return;
    const named = { id: pickedId, name: pickedName, waits: false };
    setFound((was) => (was?.id === pickedId ? was : named));
    if (typeof client.query !== "function") return;
    let live = true;
    client
      .query(WherePlaceMineQuery, { placeId: pickedId })
      .toPromise()
      .then(({ data }) => {
        if (!live || data?.place?.__typename !== "Place") return;
        setFound({ ...named, waits: waitsAt(data.place.primaryCategory) });
      })
      .catch(() => undefined);
    return () => {
      live = false;
    };
  }, [client, enabled, pickedId, pickedName]);

  const guesses = enabled && pickedId === undefined && pick?.kind !== "none";
  const fix = openedAt === null ? null : sureFix(location, openedAt);
  const lat = fix?.lat;
  const lng = fix?.lng;
  useEffect(() => {
    if (pickedId !== undefined) return;
    if (
      !guesses ||
      lat === undefined ||
      lng === undefined ||
      cellars === null ||
      typeof client.query !== "function" ||
      cellarHere({ lat, lng }, cellars)
    ) {
      setFound(undefined);
      return;
    }
    const here = { lat, lng };
    const query = client.query.bind(client);
    // A step keeps the place while it is read again; leaving it does not.
    setFound((was) =>
      was?.location !== undefined &&
      metresBetween(was.location, here) <= AT_PLACE_METRES
        ? was
        : undefined,
    );
    let live = true;
    (async () => {
      const { data } = await query(WherePlacesHereQuery, {
        bounds: boundsAround(here, AT_PLACE_METRES),
        limit: 50,
        first: 50,
      }).toPromise();
      if (data?.mapBrowse?.__typename !== "MapEntryConnection") return;
      const near = data.mapBrowse.edges
        .flatMap(({ node }) =>
          node.__typename === "MapPlace" && node.location != null
            ? [{ id: node.id, name: node.name, location: node.location }]
            : [],
        )
        .sort(
          (a, b) =>
            metresBetween(here, a.location) - metresBetween(here, b.location),
        )
        .slice(0, CHECKS);
      const yours = await Promise.all(
        near.map(async (place) => {
          const answer = await query(WherePlaceMineQuery, {
            placeId: place.id,
          }).toPromise();
          const node = answer.data?.place;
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
              ...place,
              waits: waitsAt(node.primaryCategory),
              coordinates: [place.location.lng, place.location.lat] as const,
            },
          ];
        }),
      );
      if (!live) return;
      const at = placeYouAreAt(yours.flat(), here)?.place;
      setFound(
        at === undefined
          ? undefined
          : {
              id: at.id,
              name: at.name,
              waits: at.waits,
              location: at.location,
            },
      );
    })().catch(() => undefined);
    return () => {
      live = false;
    };
  }, [client, guesses, pickedId, lat, lng, cellars]);

  const id = enabled ? found?.id : undefined;
  const name = found?.name;
  const waits = found?.waits ?? false;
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
