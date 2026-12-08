import { cookies } from "next/headers";
import { cache, type ReactNode } from "react";
import { WhereBlock } from "@/app/(authenticated)/(home)/WhereBlock";
import type { WhereCellar } from "@/app/(authenticated)/(home)/where-pick";
import { localDay } from "@/components/item/freshness";
import {
  type NearbyPlace,
  nearbyPlacesFromNodes,
} from "@/components/search/adapter";
import {
  NEARBY_PLACES_LIMIT,
  SearchCollectionStatsQuery,
  SearchNearbyPlacesQuery,
} from "@/components/search/queries";
import { ActorErrorFieldsFragment } from "@/lib/api/errors";
import { graphql, readFragment } from "@/lib/api/graphql";
import { unwrapResult } from "@/lib/api/result";
import { apiServerQuery } from "@/lib/api/urql-server";
import { FIXTURE_NOW_COOKIE, makeClock } from "@/lib/clock";
import { getGeolocationFromCookie } from "@/lib/geo-cookie/server";
import type { AiJob } from "./ai-jobs";
import { ContinueSection } from "./ContinueShelf";
import { openBottlesFromNodes, sealedSoonFromNodes } from "./continue";
import { ActivityLoadError, FriendsFeed } from "./FriendsFeed";
import { HomeInbox } from "./HomeInbox";
import { NewPersonHero } from "./HomeLayout";
import { isNewPerson, itemCountLine } from "./landing";
import { NearbySection } from "./NearbySection";
import {
  AiJobFieldsFragment,
  DRINK_SOON_READ,
  FEED_PAGE_SIZE,
  HomeContinueQuery,
  HomeDrinkSoonQuery,
  HomeFriendsFeedQuery,
  OPEN_BOTTLES_READ,
} from "./queries";

/*
 * Home's server halves. Each is its own async component behind its own
 * Suspense boundary on the page, so each streams in, and fails, on its own:
 * a section whose read fails renders nothing rather than an error over the
 * page — Home is a summary, and every row in it has a full page of its own
 * to show the error properly.
 *
 * Every read is a `cache()`d function, so one request reads each document
 * once however many sections draw from it, and `preloadHome()` starts them
 * all together from the page: without it the sections inside `NewPersonGate`
 * would only start their reads once the stats read had answered. A failed
 * read resolves to `null`/`undefined` (never rejects), so a preload nobody
 * renders — a new person's Home has no Continue — is no unhandled rejection.
 */

const readStats = cache(() =>
  apiServerQuery(SearchCollectionStatsQuery)
    .then((data) => data.me?.collectionStats)
    .catch(() => undefined),
);

/**
 * Home's top (Landing): the AI jobs the shell's watcher follows, the To
 * finish count (`toFinishCount`, the number `/to-finish` and the shelf
 * show, L27), and the viewer's cellars for the where-block and its sheet.
 */
const HomeTopQuery = graphql(
  `
  query HomeTop {
    me {
      __typename
      id
      aiJobs(first: 30) {
        edges {
          node {
            ...AiJobFields
          }
        }
      }
    }
    toFinishCount
    myCellars(first: 100) {
      __typename
      ... on CellarConnection {
        edges {
          node {
            __typename
            id
            name
            itemCount
          }
        }
      }
      ...ActorErrorFields
    }
  }
`,
  [AiJobFieldsFragment, ActorErrorFieldsFragment],
);

const readTop = cache(() => apiServerQuery(HomeTopQuery).catch(() => null));

/** Continue, Drink soon's opened half and "n to check" share this one page. */
const readOpenBottles = cache(() =>
  apiServerQuery(HomeContinueQuery, { first: OPEN_BOTTLES_READ }).catch(
    () => null,
  ),
);

// L02: sealed bottles closing soon. Its failure costs only those rows.
const readDrinkSoon = cache(() =>
  apiServerQuery(HomeDrinkSoonQuery, { first: DRINK_SOON_READ }).catch(
    () => null,
  ),
);

const readFriendsFeed = cache(() =>
  apiServerQuery(HomeFriendsFeedQuery, {
    first: FEED_PAGE_SIZE,
    after: null,
  }).catch(() => null),
);

const readNearby = cache(async () => {
  const cachedLocation = await getGeolocationFromCookie();
  const initialPlaces: NearbyPlace[] | undefined = cachedLocation
    ? await apiServerQuery(SearchNearbyPlacesQuery, {
        location: {
          lat: cachedLocation.latitude,
          lng: cachedLocation.longitude,
        },
        categories: null,
        limit: NEARBY_PLACES_LIMIT,
        first: NEARBY_PLACES_LIMIT,
      })
        .then((data) =>
          nearbyPlacesFromNodes(
            data.me?.nearbyPlaces.edges.map((edge) => edge.node) ?? [],
          ),
        )
        .catch(() => undefined)
    : undefined;
  return { cachedLocation, initialPlaces };
});

/**
 * Start every Home read at once, before the page awaits anything. The
 * sections then await promises already in flight; what each renders, and
 * when it fails, is unchanged.
 */
export function preloadHome(): void {
  void readStats();
  void readTop();
  void readOpenBottles();
  void readDrinkSoon();
  void readFriendsFeed();
  void readNearby().catch(() => undefined);
}

/**
 * The request's "now" (H-43): the wall clock, or outside production the
 * fixture day the `ca-fixture-now` cookie names (MC-clock), so a shoot's
 * server render agrees with the browser's frozen clock.
 */
const requestNow = async (): Promise<number> => {
  const jar = await cookies();
  const fixture = jar.get(FIXTURE_NOW_COOKIE)?.value;
  return makeClock({
    production: process.env.NODE_ENV === "production",
    cookie: () =>
      fixture === undefined
        ? null
        : `${FIXTURE_NOW_COOKIE}=${encodeURIComponent(fixture)}`,
    wall: () => Date.now(),
  }).now();
};

/** "240 items" under the greeting; "No items yet" for a new person (HOM-7, HOM-16). */
export async function CollectionLine() {
  const stats = await readStats();
  if (stats === undefined) return null;
  return (
    <p className="t-cap tabular m-0 animate-in fade-in text-ink-2 duration-(--ca-dur-medium) ease-enter">
      {itemCountLine(stats)}
    </p>
  );
}

/**
 * The new-person Home or the full one. Someone with no items yet gets the
 * hero alone (Landing first-run: one call to action, no where-block or
 * shortcuts), after any draft waiting on them; a failed read is not taken
 * for "new" and draws the full Home.
 */
export async function NewPersonGate({
  toFinish,
  full,
}: {
  toFinish: ReactNode;
  full: ReactNode;
}) {
  const stats = await readStats();
  if (stats === undefined || !isNewPerson(stats)) return full;
  return (
    <>
      {toFinish}
      <NewPersonHero />
    </>
  );
}

/** "You're at" (HOM-3): the viewer's cellars; where they are is the browser's. */
export async function WhereSection() {
  const data = await readTop();
  const result =
    data === null ? null : unwrapResult(data.myCellars, "CellarConnection");
  const cellars: WhereCellar[] =
    result?.ok === true
      ? result.data.edges.map(({ node }) => ({
          id: node.id,
          name: node.name,
          itemCount: node.itemCount,
        }))
      : [];
  return <WhereBlock cellars={cellars} />;
}

/** The To finish row (HOM-5), and the AI jobs the shell's watcher follows. */
export async function ToFinishSection() {
  const data = await readTop();
  if (data === null) return null;
  const jobs: AiJob[] =
    data.me?.aiJobs.edges.map((edge) =>
      readFragment(AiJobFieldsFragment, edge.node),
    ) ?? [];
  return <HomeInbox initialJobs={jobs} toFinish={data.toFinishCount} />;
}

/** Open (the rail and "Rate the n") and Drink soon (sealed, with Open). */
export async function ContinueSectionServer() {
  const [data, soonData] = await Promise.all([
    readOpenBottles(),
    readDrinkSoon(),
  ]);
  const bottles = openBottlesFromNodes(
    data?.me?.openBottles.edges.map((edge) => edge.node) ?? [],
  );
  // After the reads, which waited for the request (F-25): the clock is safe.
  // MC-clock, not `Date.now()` (H-43).
  const now = await requestNow();
  const sealed = sealedSoonFromNodes(
    soonData?.me?.drinkSoon.edges.map((edge) => edge.node) ?? [],
    localDay(new Date(now)),
  );
  if (bottles.length === 0 && sealed.length === 0) return null;
  return (
    <ContinueSection
      bottles={bottles}
      total={data?.me?.openBottles.totalCount ?? bottles.length}
      sealed={sealed}
      serverNow={now}
    />
  );
}

/**
 * Activity's first page; the rest pages in on the client. A failed read
 * draws Landing `feed-error` (H5-25); the page's fallback is `feed-loading`.
 */
export async function FriendsSection({ viewerId }: { viewerId: string }) {
  const data = await readFriendsFeed();
  if (data === null) return <ActivityLoadError />;
  const feed = data.me?.friendsFeed;
  const friends = unwrapResult(data.myFriends, "FriendConnection");
  return (
    <FriendsFeed
      initialNodes={feed?.edges.map((edge) => edge.node) ?? []}
      initialCursor={feed?.pageInfo.endCursor ?? null}
      initialHasMore={feed?.pageInfo.hasNextPage ?? false}
      friendCount={friends.ok ? (friends.data.totalCount ?? null) : null}
      viewerId={viewerId}
    />
  );
}

/** Nearby, pre-read from the location cookie when there is one. */
export async function NearbySectionServer() {
  const { cachedLocation, initialPlaces } = await readNearby();
  return (
    <NearbySection
      initialPlaces={initialPlaces}
      cachedLocation={cachedLocation}
    />
  );
}
