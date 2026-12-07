import { cookies } from "next/headers";
import { cache, type ReactNode } from "react";
import { ICON_STROKE, Ranked } from "@/components/app/icons";
import { PersonRow } from "@/components/app/parts/PersonRow";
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
import { readFragment } from "@/lib/api/graphql";
import { unwrapResult } from "@/lib/api/result";
import { apiServerQuery } from "@/lib/api/urql-server";
import { getGeolocationFromCookie } from "@/lib/geo-cookie/server";
import type { AiJob } from "./ai-jobs";
import { ContinueSection } from "./ContinueShelf";
import { openBottlesFromNodes, sealedSoonFromNodes } from "./continue";
import { FriendsFeed } from "./FriendsFeed";
import { HomeInbox } from "./HomeInbox";
import { NewPersonHero, SEE_ALL_CLASS, SectionHead } from "./HomeLayout";
import {
  type AiQuotaRow,
  type IncomingRequest,
  type PendingSuggestion,
  toCheckFromNodes,
} from "./inbox";
import { bottleCountLine, isNewPerson } from "./landing";
import { NearbySection } from "./NearbySection";
import { PressLink } from "./PressLink";
import {
  AiJobFieldsFragment,
  DRINK_SOON_READ,
  FEED_PAGE_SIZE,
  FRIENDS_RANKED_LIMIT,
  HomeContinueQuery,
  HomeDrinkSoonQuery,
  HomeFriendsFeedQuery,
  HomeFriendsRankedQuery,
  HomeInboxQuery,
  OPEN_BOTTLES_READ,
} from "./queries";
import { parseSeenCookie, SEEN_COOKIE_NAME } from "./seen-cookie";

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

const readInbox = cache(() => apiServerQuery(HomeInboxQuery).catch(() => null));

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

const readFriendsRanked = cache(() =>
  apiServerQuery(HomeFriendsRankedQuery, {
    first: FRIENDS_RANKED_LIMIT,
  }).catch(() => null),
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
  void readInbox();
  void readOpenBottles();
  void readDrinkSoon();
  void readFriendsRanked();
  void readFriendsFeed();
  void readNearby().catch(() => undefined);
}

/** "240 bottles", beside the greeting; nothing for a new person (CROSS-LOT 3). */
export async function CollectionLine() {
  const stats = await readStats();
  const line = stats === undefined ? null : bottleCountLine(stats);
  if (line === null) return null;
  return (
    <p className="t-cap tabular m-0 animate-in fade-in text-ink-2 duration-(--ca-dur-medium) ease-enter">
      {line}
    </p>
  );
}

/**
 * The new-person Home or the full one. Someone with no bottles yet gets the
 * hero (and still any friend request or AI work waiting on them); a failed
 * read is not taken for "new" and draws the full Home.
 */
export async function NewPersonGate({
  inbox,
  full,
}: {
  inbox: ReactNode;
  full: ReactNode;
}) {
  const stats = await readStats();
  if (stats === undefined || !isNewPerson(stats)) return full;
  return (
    <>
      {inbox}
      <NewPersonHero />
    </>
  );
}

/** The AI tray and "Waiting on you". */
export async function InboxSection() {
  const [data, open, jar] = await Promise.all([
    readInbox(),
    // "n to check" names open bottles from Continue's page; if that read
    // fails, the server's count still shows the row (F-123).
    readOpenBottles(),
    cookies(),
  ]);
  if (data === null) return null;
  const jobs: AiJob[] =
    data.me?.aiJobs.edges.map((edge) =>
      readFragment(AiJobFieldsFragment, edge.node),
    ) ?? [];
  const discoveries = unwrapResult(
    data.myDiscoveries,
    "MatchSuggestionConnection",
  );
  const suggestions: PendingSuggestion[] = discoveries.ok
    ? discoveries.data.edges.map((edge) => ({
        id: edge.node.id,
        menuScanId: edge.node.menuScanId,
        accepted: edge.node.accepted,
        rejected: edge.node.rejected,
        menuItemName: edge.node.menuItemName,
        createdAt: edge.node.createdAt as string | null,
        place: { id: edge.node.place.id, name: edge.node.place.name },
      }))
    : [];
  const incoming = unwrapResult(
    data.myFriendRequests,
    "FriendRequestConnection",
  );
  const requests: IncomingRequest[] = incoming.ok
    ? incoming.data.edges.map((edge) => ({
        id: edge.node.id,
        status: edge.node.status,
        user: {
          id: edge.node.user.id,
          displayName: edge.node.user.displayName,
          avatarUrl: edge.node.user.avatarUrl,
        },
      }))
    : [];
  const quota = unwrapResult(data.myAiQuota, "AiQuotaConnection");
  const quotas: AiQuotaRow[] = quota.ok
    ? quota.data.edges.map(({ node }) => ({
        kind: node.kind,
        service: node.service,
        used: node.used,
        limit: node.limit,
        resetsAt: node.resetsAt as string,
      }))
    : [];
  return (
    <HomeInbox
      initialJobs={jobs}
      suggestions={suggestions}
      requests={requests}
      needsDetails={data.needsDetailsCount}
      toCheck={toCheckFromNodes(
        open?.me?.openBottles.edges.map((edge) => edge.node) ?? [],
        // F-123: the server's count, sealed bottles too (F-76).
        data.me?.unconfirmedBottleCount ?? 0,
      )}
      quotas={quotas}
      initialSeen={parseSeenCookie(jar.get(SEEN_COOKIE_NAME)?.value)}
    />
  );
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
  const now = Date.now();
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

/** D1: friends' tier lists, a card of rows (Shell-Home "Friends ranked"). */
export async function FriendsRankedSection() {
  const data = await readFriendsRanked();
  if (data === null) return null;
  const lists = unwrapResult(data.myTierLists, "TierListConnection");
  if (!lists.ok || lists.data.edges.length === 0) return null;
  return (
    <section aria-labelledby="friends-ranked" className="flex flex-col gap-2">
      <SectionHead
        id="friends-ranked"
        title="Friends ranked"
        action={
          <PressLink href="/tier-lists" className={SEE_ALL_CLASS}>
            See all
          </PressLink>
        }
      />
      <ul className="m-0 flex list-none flex-col divide-y divide-rule overflow-hidden rounded-md border border-edge bg-card p-0">
        {lists.data.edges.map(({ node }) => (
          <li
            key={node.id}
            className="px-3.5 has-[a[data-slot=link]:active]:bg-raised"
          >
            {node.createdBy === null ? (
              <div className="relative flex min-h-14 items-center gap-3">
                <Ranked
                  aria-hidden
                  strokeWidth={ICON_STROKE}
                  className="size-6 text-glyph"
                />
                <PressLink
                  href={`/tier-lists/${node.id}`}
                  overlay
                  className="t-head min-w-0 flex-1 truncate text-ink"
                >
                  {node.name}
                </PressLink>
              </div>
            ) : (
              <PersonRow
                displayName={node.createdBy.displayName}
                avatarUrl={node.createdBy.avatarUrl}
                name={
                  <PressLink href={`/tier-lists/${node.id}`} overlay>
                    {node.name}
                  </PressLink>
                }
                status={`${node.createdBy.displayName} · ${node.itemCount} ranked`}
                chevron
              />
            )}
          </li>
        ))}
      </ul>
    </section>
  );
}

/** The Friends feed's first page; the rest pages in on the client. */
export async function FriendsSection({ viewerId }: { viewerId: string }) {
  const data = await readFriendsFeed();
  if (data === null) return null;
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
