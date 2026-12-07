"use client";

import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import Image from "next/image";
import { useEffect, useMemo, useState } from "react";
import { EmptyState } from "@/components/app/EmptyState";
import { FilterChip } from "@/components/app/FilterChip";
import { ICON_STROKE, People, Place, Recipe } from "@/components/app/icons";
import { ActivityItem } from "@/components/app/parts/ActivityItem";
import { SegmentedControl } from "@/components/app/SegmentedControl";
import { ShowMore } from "@/components/app/ShowMore";
import { itemTypeTokens } from "@/components/app/TypeChip";
import type { ApiItemType } from "@/components/cellar-api/itemTypes";
import { InviteFriendButton } from "@/components/friend/InviteFriendButton";
import { Skeleton } from "@/components/ui/skeleton";
import { WantToTryButton } from "@/components/want-to-try/WantToTryButton";
import type { ApiFailure, ApiResult } from "@/lib/api/result";
import { formatDistance } from "@/lib/items/distance";
import { distance, tween } from "@/lib/motion";
import type { Page } from "@/lib/paging/paged-connection";
import { usePagedConnection } from "@/lib/paging/use-paged-connection";
import { cn } from "@/lib/utils";
import { getNextPlaceholder } from "@/utilities";
import {
  ACTIVITY_CHIPS,
  type ActivityChip,
  AUTHOR_CHIPS,
  AUTHORS_OF_CHIP,
  type AuthorChip,
  FEED_FILTERS,
  type FeedAuthors,
  type FeedBurst,
  type FeedFilter,
  type FeedKind,
  type FeedNode,
  feedEntriesFromNodes,
  filterBursts,
  groupBursts,
  KINDS_OF_CHIP,
} from "./feed";
import { SEE_ALL_CLASS, SectionHead } from "./HomeLayout";
import { PressLink } from "./PressLink";
import { FEED_PAGE_SIZE, HomeFriendsFeedQuery } from "./queries";

/** A page with no `me` — signed out mid-session, or a resolver that threw. */
const NO_FEED: ApiFailure = {
  __typename: "TransportError",
  code: "TRANSPORT",
  reason: null,
  retryAt: null,
  message: "The feed did not load.",
};

const isItemType = (type: string): type is ApiItemType =>
  Object.hasOwn(itemTypeTokens, type);

/** "3 days ago", once mounted (a relative time is a hydration mismatch). */
const useAgo = () => {
  const [now, setNow] = useState<number | null>(null);
  useEffect(() => setNow(Date.now()), []);
  return (iso: string): string | null => {
    if (now === null) return null;
    const text = formatDistance(iso, now);
    return text === "" ? null : `${text} ago`;
  };
};

/** What one read of `me.friendsFeed` asks for (MC-feed). */
type FeedArgs = {
  readonly authors: FeedAuthors;
  readonly kinds: readonly FeedKind[];
};

/**
 * The feed's paged read: `me.friendsFeed` for `args`, a page at a time; a
 * chip that changes `args` resets it (`feed.reset(next, { clear: true })`).
 */
const useFeed = ({
  initialNodes,
  initialCursor,
  initialHasMore,
  initialArgs,
}: {
  initialNodes: readonly FeedNode[];
  initialCursor: string | null;
  initialHasMore: boolean;
  initialArgs: FeedArgs;
}) =>
  usePagedConnection({
    query: HomeFriendsFeedQuery,
    variables: (args: FeedArgs, after) => ({
      first: FEED_PAGE_SIZE,
      after,
      authors: args.authors,
      kinds: [...args.kinds],
    }),
    select: (data): ApiResult<Page<FeedNode>> => {
      const connection = data?.me?.friendsFeed;
      if (connection === undefined) return { ok: false, error: NO_FEED };
      return {
        ok: true,
        data: {
          rows: connection.edges.map((edge) => edge.node),
          endCursor: connection.pageInfo.endCursor ?? null,
          hasNextPage: connection.pageInfo.hasNextPage,
        },
      };
    },
    initial: {
      rows: initialNodes,
      endCursor: initialCursor,
      hasNextPage: initialHasMore,
    },
    initialArgs,
  });

const AUTHOR_OPTIONS = AUTHOR_CHIPS.map((label) => ({
  value: label,
  label,
}));

/**
 * Home's feed (X10, RA-19(2): Home's feed is Activity's All): the viewer's
 * and their friends' activity (`authors: ALL`) as kit activity cards, bursts
 * folded into one (`feed.ts`), a page at a time — "Show more" reads the next
 * page and the bursts regroup over everything loaded, so a burst a page cut
 * in two joins up. All / You / Friends (O-5) re-read the feed for those
 * authors; the kind chips (All, Rated, Ranked, Added) narrow what is loaded.
 * "See all" opens `/activity`.
 *
 * With no friends and nothing of the viewer's it is the kit's empty state:
 * glyph, one line, Invite.
 */
export function FriendsFeed({
  initialNodes,
  initialCursor,
  initialHasMore,
  friendCount,
  viewerId,
}: {
  initialNodes: readonly FeedNode[];
  initialCursor: string | null;
  initialHasMore: boolean;
  /** Null when the count could not be read: then no empty state is claimed. */
  friendCount: number | null;
  viewerId: string;
}) {
  const feed = useFeed({
    initialNodes,
    initialCursor,
    initialHasMore,
    initialArgs: { authors: AUTHORS_OF_CHIP.All, kinds: [] },
  });
  const [author, setAuthor] = useState<AuthorChip>("All");
  const [filter, setFilter] = useState<FeedFilter>("All");

  const bursts = useMemo(
    () => groupBursts(feedEntriesFromNodes(feed.rows, viewerId)),
    [feed.rows, viewerId],
  );
  const shown = filterBursts(bursts, filter);
  const resetting = feed.status === "resetting";
  const invite = (
    <div className="rounded-md border border-edge bg-card">
      <EmptyState
        illustration={<People aria-hidden strokeWidth={ICON_STROKE} />}
        title="Taste is better compared"
        description="Friends see what you rate and rank, and you see theirs"
        action={<InviteFriendButton />}
        className="px-2 py-6"
      />
    </div>
  );

  if (bursts.length === 0 && author === "All" && !resetting) {
    if (friendCount !== 0) return null;
    return (
      <section
        aria-labelledby="friends-heading"
        className="flex flex-col gap-2"
      >
        <SectionHead id="friends-heading" title="Activity" />
        {invite}
      </section>
    );
  }

  const changeAuthor = (next: AuthorChip) => {
    setAuthor(next);
    void feed.reset(
      { authors: AUTHORS_OF_CHIP[next], kinds: [] },
      { clear: true },
    );
  };

  return (
    <section aria-labelledby="friends-heading" className="flex flex-col gap-2">
      <SectionHead
        id="friends-heading"
        title="Activity"
        action={
          <PressLink href="/activity" className={SEE_ALL_CLASS}>
            See all
          </PressLink>
        }
      />
      <SegmentedControl
        aria-label="Whose"
        size="sm"
        value={author}
        onValueChange={changeAuthor}
        options={AUTHOR_OPTIONS}
      />
      <fieldset className="-mx-4 m-0 flex min-w-0 gap-2 border-0 py-0 overflow-x-auto px-4 [scrollbar-width:none] md:mx-0 md:flex-wrap md:px-0 [&::-webkit-scrollbar]:hidden">
        <legend className="sr-only">Show</legend>
        {FEED_FILTERS.map((name) => (
          <FilterChip
            key={name}
            selected={filter === name}
            onClick={() => setFilter(name)}
          >
            {name}
          </FilterChip>
        ))}
      </fieldset>
      {author === "Friends" && friendCount === 0 && bursts.length === 0 ? (
        invite
      ) : (
        <BurstList
          bursts={shown}
          busy={resetting}
          empty={
            author === "You"
              ? "Nothing like that from you yet"
              : "Nothing like that yet"
          }
        />
      )}
      <FeedFooter feed={feed} />
      {friendCount === 0 && bursts.length > 0 && author !== "Friends" && (
        // HOM-19: no friends yet, under the viewer's own rows. 5B's J-7
        // gives the row its look.
        <div className="flex min-h-11 items-center justify-between gap-2">
          <p className="t-cap m-0 text-ink-2">
            See what your friends drink and rank
          </p>
          <InviteFriendButton />
        </div>
      )}
    </section>
  );
}

/**
 * `/activity` (J-7 back end, HOM-19, PAR-1): the mixed feed (`authors: ALL`),
 * paged, under the kind chips (O-5 over HOM-21: All, Rated, Ranked, Had,
 * Added), each a server-side `kinds` filter so it pages with the feed. The
 * cards are Home's (`BurstItem`); 5B's J-7 gives the page its look.
 */
export function ActivityFeed({
  initialNodes,
  initialCursor,
  initialHasMore,
  viewerId,
}: {
  initialNodes: readonly FeedNode[];
  initialCursor: string | null;
  initialHasMore: boolean;
  viewerId: string;
}) {
  const feed = useFeed({
    initialNodes,
    initialCursor,
    initialHasMore,
    initialArgs: { authors: "ALL", kinds: [] },
  });
  const [chip, setChip] = useState<ActivityChip>("All");
  const bursts = useMemo(
    () => groupBursts(feedEntriesFromNodes(feed.rows, viewerId)),
    [feed.rows, viewerId],
  );
  const resetting = feed.status === "resetting";

  const changeChip = (next: ActivityChip) => {
    if (next === chip) return;
    setChip(next);
    void feed.reset(
      { authors: "ALL", kinds: KINDS_OF_CHIP[next] },
      { clear: true },
    );
  };

  return (
    <div className="flex flex-col gap-3">
      <fieldset className="-mx-4 m-0 flex min-w-0 gap-2 border-0 py-0 overflow-x-auto px-4 [scrollbar-width:none] md:mx-0 md:flex-wrap md:px-0 [&::-webkit-scrollbar]:hidden">
        <legend className="sr-only">Show</legend>
        {ACTIVITY_CHIPS.map((name) => (
          <FilterChip
            key={name}
            selected={chip === name}
            onClick={() => changeChip(name)}
          >
            {name}
          </FilterChip>
        ))}
      </fieldset>
      {bursts.length === 0 && !resetting && feed.failure === null ? (
        <EmptyState
          illustration={<People aria-hidden strokeWidth={ICON_STROKE} />}
          title={chip === "All" ? "Nothing here yet" : "Nothing like that yet"}
          description="What you and your friends rate, rank, have and add shows here"
          action={<InviteFriendButton />}
        />
      ) : (
        <BurstList bursts={bursts} busy={resetting} empty="" />
      )}
      <FeedFooter feed={feed} />
    </div>
  );
}

/** The cards, newest first; `empty` when a chip leaves none. */
function BurstList({
  bursts,
  busy,
  empty,
}: {
  bursts: readonly FeedBurst[];
  busy: boolean;
  empty: string;
}) {
  const ago = useAgo();
  const reduced = useReducedMotion();
  if (bursts.length === 0) {
    if (busy) {
      return (
        <div
          role="status"
          aria-label="Loading activity"
          className="flex flex-col gap-2"
        >
          {[0, 1, 2].map((n) => (
            <Skeleton key={n} className="h-20 w-full rounded-md" />
          ))}
        </div>
      );
    }
    return empty === "" ? null : (
      <p className="t-cap m-0 py-4 text-center text-ink-3">{empty}</p>
    );
  }
  return (
    <ul
      aria-busy={busy || undefined}
      className="m-0 flex list-none flex-col gap-2 p-0"
    >
      <AnimatePresence initial={false}>
        {bursts.map((burst) => (
          <motion.li
            key={burst.id}
            initial={reduced ? false : { opacity: 0, y: distance.list }}
            animate={{ opacity: 1, y: 0 }}
            transition={tween("short", "enter")}
          >
            <BurstItem burst={burst} ago={ago(burst.timestamp)} />
          </motion.li>
        ))}
      </AnimatePresence>
    </ul>
  );
}

/** The load-more failure line and "Show more". */
function FeedFooter({ feed }: { feed: ReturnType<typeof useFeed> }) {
  return (
    <>
      {feed.failure !== null && (
        <p role="alert" className="t-cap m-0 text-danger">
          More couldn't be loaded. Try again.
        </p>
      )}
      {feed.hasNextPage && (
        <ShowMore
          pending={feed.status === "loadingMore"}
          disabled={!feed.canLoadMore}
          onClick={() => void feed.loadMore()}
        />
      )}
    </>
  );
}

/** A 44 thumb: the thing's photo, else its kind's glyph flat on raised. */
function Thumb({ burst }: { burst: FeedBurst }) {
  const [first] = burst.entries;
  if (first === undefined) return null;
  const Glyph = isItemType(first.itemType)
    ? itemTypeTokens[first.itemType].glyph
    : first.itemType === "RECIPE"
      ? Recipe
      : Place;
  const kind = isItemType(first.itemType)
    ? first.itemType
    : first.itemType === "RECIPE"
      ? "recipe"
      : "place";
  return (
    <span
      data-thumb={first.itemImageUrl ? undefined : kind}
      className="relative flex size-11 shrink-0 items-center justify-center overflow-hidden rounded-sm bg-raised"
    >
      {first.itemImageUrl ? (
        <Image
          src={first.itemImageUrl}
          alt=""
          fill
          sizes="44px"
          placeholder={getNextPlaceholder(first.itemPlaceholder)}
          className="object-cover"
        />
      ) : (
        // A Made-it log (L08): the recipe stands for the item (H-13).
        <Glyph
          aria-hidden
          strokeWidth={ICON_STROKE}
          className="size-5 text-glyph"
        />
      )}
      {burst.entries.length > 1 && (
        <span className="t-micro tabular absolute right-0.5 bottom-0.5 rounded-sm bg-card px-1 text-ink">
          {burst.entries.length}
        </span>
      )}
    </span>
  );
}

function BurstItem({ burst, ago }: { burst: FeedBurst; ago: string | null }) {
  const [first] = burst.entries;
  const single = burst.entries.length === 1 ? first : undefined;
  // The token that goes where the row goes stretches over the card (the
  // stretched-link pattern); any other link sits above it.
  const overlayAt = burst.sentence.findIndex(
    (token) => token.href === burst.href,
  );
  return (
    <ActivityItem
      who={burst.userName}
      avatarUrl={burst.userAvatar}
      time={ago ?? ""}
      sentence={burst.sentence.map((token, index) =>
        token.href !== undefined ? (
          <PressLink
            // biome-ignore lint/suspicious/noArrayIndexKey: tokens are positional and never reorder.
            key={index}
            href={token.href}
            overlay={index === overlayAt}
            className={cn(
              "t-head text-ink",
              index !== overlayAt && "relative z-10",
            )}
          >
            {token.text}
          </PressLink>
        ) : (
          <span
            // biome-ignore lint/suspicious/noArrayIndexKey: as above.
            key={index}
            className={cn(token.strong && "t-head text-ink")}
          >
            {token.text}
          </span>
        ),
      )}
      detail={
        <>
          <Thumb burst={burst} />
          {burst.detail !== null && (
            <span className="t-cap line-clamp-2 min-w-0 flex-1 text-ink-2">
              {burst.detail}
            </span>
          )}
          {single?.save != null && (
            <WantToTryButton
              target={single.save.target}
              saved={single.save.saved}
              name={single.itemName}
              size="sm"
              className="relative z-10 ml-auto"
            />
          )}
        </>
      }
    />
  );
}
