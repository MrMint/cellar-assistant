import { cookies } from "next/headers";
import { cache, type ReactNode } from "react";
import {
  HomeTopQuery,
  menuMatchCount,
} from "@/app/(authenticated)/(home)/queries";
import { WhereBlock } from "@/app/(authenticated)/(home)/WhereBlock";
import { SearchCollectionStatsQuery } from "@/components/search/queries";
import { readFragment } from "@/lib/api/graphql";
import { unwrapResult } from "@/lib/api/result";
import { DrinkTonightQuery } from "@/lib/api/tonight";
import { apiServerQuery } from "@/lib/api/urql-server";
import { FIXTURE_NOW_COOKIE, makeClock } from "@/lib/clock";
import { getGeolocationFromCookie } from "@/lib/geo-cookie/server";
import { ALL_BOTTLES_HREF } from "@/lib/links";
import { getTimeZoneFromCookie } from "@/lib/time-zone/server";
import type { AiJob } from "./ai-jobs";
import { ContinueSection } from "./ContinueShelf";
import { CountDoor } from "./CountDoor";
import { openBottlesFromNodes } from "./continue";
import { DrinkTonightHere } from "./DrinkTonight";
import { firstTonight, hasTonight, tonightAnswer } from "./drink-tonight";
import { ActivityLoadError, FriendsFeed } from "./FriendsFeed";
import { HomeInbox } from "./HomeInbox";
import { hasNoBottles, isNewPerson, itemCountLine } from "./landing";
import { NearbySection } from "./NearbySection";
import { NEAR_READ, type NearPlace, nearPlacesFromNodes } from "./near";
import {
  AiJobFieldsFragment,
  FEED_PAGE_SIZE,
  HomeContinueQuery,
  HomeFinishedQuery,
  HomeFriendsFeedQuery,
  HomeNearbyPlacesQuery,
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

/** How many are finished, asked only when none are left (YB-8). */
const readFinished = cache(async (): Promise<number> => {
  const stats = await readStats();
  if (stats === undefined || !hasNoBottles(stats)) return 0;
  return await apiServerQuery(HomeFinishedQuery)
    .then((data) => data.me?.finished.bottleCount ?? 0)
    .catch(() => 0);
});

const readTop = cache(() => apiServerQuery(HomeTopQuery).catch(() => null));

/** The Open rail's page. */
const readOpenBottles = cache(() =>
  apiServerQuery(HomeContinueQuery, { first: OPEN_BOTTLES_READ }).catch(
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
  const initialPlaces: NearPlace[] | undefined = cachedLocation
    ? await apiServerQuery(HomeNearbyPlacesQuery, {
        location: {
          lat: cachedLocation.latitude,
          lng: cachedLocation.longitude,
        },
        categories: null,
        limit: NEAR_READ,
        first: NEAR_READ,
      })
        .then((data) =>
          nearPlacesFromNodes(
            data.me?.nearbyPlaces.edges.map((edge) => edge.node) ?? [],
          ),
        )
        .catch(() => undefined)
    : undefined;
  return { cachedLocation, initialPlaces };
});

/**
 * Drink tonight's three, for every cellar of yours: which one you are at is
 * known only in the browser (T2). The rest of the list stays here; the sheet
 * reads it as it opens. Whose tonight it is takes their zone: before their
 * browser has written it nothing is read, and the row asks from there (R-352).
 */
const readTonight = cache(async () => {
  const zone = await getTimeZoneFromCookie();
  const read = async (timeZone: string) =>
    tonightAnswer(
      await apiServerQuery(DrinkTonightQuery, { timeZone, cellarId: null }),
      await requestNow(),
      timeZone,
    );
  return {
    zone,
    first: zone === null ? null : await firstTonight(read(zone)),
  };
});

/**
 * Start every Home read at once, before the page awaits anything. The
 * sections then await promises already in flight; what each renders, and
 * when it fails, is unchanged.
 */
export function preloadHome(): void {
  void readStats();
  void readTop();
  void readTonight().catch(() => undefined);
  void readOpenBottles();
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

/**
 * With one cellar there is nothing to gather: Home's doors to All bottles go
 * to that cellar. `myCellars` leads with your own.
 */
const readOnlyCellar = async (cellarCount: number): Promise<string | null> => {
  if (cellarCount !== 1) return null;
  const mine = unwrapResult((await readTop())?.myCellars, "CellarConnection");
  return mine.ok ? (mine.data.edges[0]?.node.id ?? null) : null;
};

/**
 * "240 bottles" under the greeting, a door to all of them (All-bottles
 * `door-home`); "No bottles yet" for a new person, who has none to see
 * (HOM-7, HOM-16).
 */
export async function CollectionLine({
  inline = false,
}: {
  /** The desktop header's meta line, which is its own `p` already. */
  inline?: boolean;
}) {
  const stats = await readStats();
  if (stats === undefined) return null;
  const finished = await readFinished();
  const line = itemCountLine(stats, finished);
  if (isNewPerson(stats, finished)) {
    return inline ? (
      <span className="inline-flex h-9 items-center">{line}</span>
    ) : (
      <p className="t-cap m-0 animate-in fade-in text-ink-2 duration-(--ca-dur-medium) ease-enter">
        {line}
      </p>
    );
  }
  const only = await readOnlyCellar(stats.cellarCount);
  return (
    <CountDoor
      href={only === null ? ALL_BOTTLES_HREF : `/cellars/${only}/items`}
      inline={inline}
    >
      {line}
    </CountDoor>
  );
}

/**
 * The new-person Home or the full one. Someone with no items yet gets
 * `first` (the hero after any draft waiting on them); a failed read is not
 * taken for "new" and draws the full Home.
 */
export async function NewPersonGate({
  first,
  full,
}: {
  first: ReactNode;
  full: ReactNode;
}) {
  const stats = await readStats();
  if (stats === undefined || !isNewPerson(stats, await readFinished())) {
    return full;
  }
  return first;
}

/**
 * "You're at" (HOM-3). Nothing to read on the server: the block reads the
 * cellars the viewer may add to itself (`useWhereCellars`, W1-3, FI1-13),
 * and where they are is the browser's (H5-135).
 */
export function WhereSection() {
  return <WhereBlock />;
}

/** Drink tonight's row; nothing when nothing fits, or the read failed. */
export async function TonightSection() {
  const { first, zone } = await readTonight();
  if (zone !== null && !hasTonight(first)) return null;
  return <DrinkTonightHere first={first} zone={zone} />;
}

/** The To finish row (HOM-5), and the AI jobs the shell's watcher follows. */
export async function ToFinishSection() {
  const data = await readTop();
  if (data === null) return null;
  const jobs: AiJob[] =
    data.me?.aiJobs.edges.map((edge) =>
      readFragment(AiJobFieldsFragment, edge.node),
    ) ?? [];
  return (
    <HomeInbox
      initialJobs={jobs}
      toFinish={data.toFinishCount}
      menuMatches={menuMatchCount(data.toFinishMenuMatches)}
    />
  );
}

/**
 * The Open rail. Drink soon and "Rate the n" left Home (F-34): Drink soon is
 * the Cellars index's, with no one-tap Open.
 */
export async function ContinueSectionServer() {
  const data = await readOpenBottles();
  const bottles = openBottlesFromNodes(
    data?.me?.openBottles.edges.map((edge) => edge.node) ?? [],
  );
  if (bottles.length === 0) return null;
  // After the read, which waited for the request (F-25): the clock is safe.
  // MC-clock, not `Date.now()` (H-43).
  const now = await requestNow();
  const stats = await readStats();
  return (
    <ContinueSection
      bottles={bottles}
      cellarCount={stats?.cellarCount}
      total={data?.me?.openBottles.totalCount ?? bottles.length}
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

/**
 * A new person's Activity (START-16): on a phone only when they have a
 * friend, whose rows are then all there is to see; from `lg` always, with
 * Invite a friend when it is empty (`home-empty`).
 */
export async function FirstActivity({ children }: { children: ReactNode }) {
  const data = await readFriendsFeed();
  const friends = unwrapResult(data?.myFriends, "FriendConnection");
  const hasFriend = friends.ok && (friends.data.totalCount ?? 0) > 0;
  return (
    <div className={hasFriend ? "contents" : "hidden lg:contents"}>
      {children}
    </div>
  );
}

/**
 * Nearby, pre-read from the location cookie when there is one. Home draws it
 * in both slots (F-182); each draws only when Near belongs there.
 */
export async function NearbySectionServer({
  slot,
}: {
  slot: "at-place" | "after-open";
}) {
  const { cachedLocation, initialPlaces } = await readNearby();
  return (
    <NearbySection
      slot={slot}
      initialPlaces={initialPlaces}
      cachedLocation={cachedLocation}
    />
  );
}
