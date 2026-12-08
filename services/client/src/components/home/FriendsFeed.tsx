"use client";

import Image from "next/image";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useState } from "react";
import { EmptyState } from "@/components/app/EmptyState";
import { FilterChip } from "@/components/app/FilterChip";
import {
  Add,
  Check,
  ChevronRight,
  ICON_STROKE,
  People,
  PersonAdd,
  Place,
  Ranked,
  Recipe,
  Star,
} from "@/components/app/icons";
import { Link } from "@/components/app/Link";
import { ActivityList, ActivityRow } from "@/components/app/parts/ActivityItem";
import { RankChip } from "@/components/app/parts/Rank";
import { Stars } from "@/components/app/parts/Stars";
import { ShowMore } from "@/components/app/ShowMore";
import { itemTypeTokens } from "@/components/app/TypeChip";
import type { ApiItemType } from "@/components/cellar-api/itemTypes";
import { InviteSheet } from "@/components/share/InviteFriendsCard";
import { LoadError, LoadErrorRow } from "@/components/shell/ShellMessage";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { WantToTryButton } from "@/components/want-to-try/WantToTryButton";
import type { ApiFailure, ApiResult } from "@/lib/api/result";
import { now as clockNow } from "@/lib/clock";
import { feedback, HapticOverlay } from "@/lib/feedback";
import type { Page } from "@/lib/paging/paged-connection";
import { usePagedConnection } from "@/lib/paging/use-paged-connection";
import { getNextPlaceholder } from "@/utilities";
import {
  ACTIVITY_CHIPS,
  type ActivityChip,
  AUTHOR_CHIPS,
  AUTHORS_OF_CHIP,
  type AuthorChip,
  dayWord,
  FEED_RESET,
  type FeedAuthors,
  type FeedKind,
  type FeedNode,
  type FeedRow,
  type FeedVerb,
  feedEntriesFromNodes,
  groupRows,
  HOME_FEED_ROWS,
  KINDS_OF_CHIP,
  localDay,
  localDayWindow,
  rowLabel,
  singleRows,
  utcDay,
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

/**
 * The clock, once mounted: a day word ("Today") and a local calendar day are
 * a hydration mismatch, so the server render and the first client pass use
 * UTC days and print no day; the browser's own follow.
 */
const useMountedNow = (): number | null => {
  const [now, setNow] = useState<number | null>(null);
  useEffect(() => setNow(clockNow()), []);
  return now;
};

/** The rows for what is loaded, grouped by the right day for this pass. */
const useRows = (
  nodes: readonly FeedNode[],
  viewerId: string,
  now: number | null,
) =>
  useMemo(
    () =>
      groupRows(
        feedEntriesFromNodes(nodes, viewerId),
        now === null ? utcDay : localDay,
      ),
    [nodes, viewerId, now],
  );

/** What one read of `me.friendsFeed` asks for (MC-feed). */
type FeedArgs = {
  readonly authors: FeedAuthors;
  readonly kinds: readonly FeedKind[];
  /** The day view (H5-29): one person, one local day. */
  readonly authorId?: string;
  readonly during?: { readonly from: string; readonly until: string };
};

/**
 * The feed's paged read: `me.friendsFeed` for `args`, a page at a time; a
 * chip that changes `args` resets it (`feed.reset(next, FEED_RESET)`).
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
      authorId: args.authorId ?? null,
      from: args.during?.from ?? null,
      until: args.during?.until ?? null,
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

/**
 * The whose chips (O-5, L47): All, You, Friends, 44 tall, one picked. Home
 * and `/activity` draw the same row.
 */
function AuthorChips({
  value,
  onChange,
}: {
  value: AuthorChip;
  onChange: (next: AuthorChip) => void;
}) {
  return (
    <fieldset className="-mx-4 m-0 flex min-w-0 gap-2 overflow-x-auto border-0 px-4 py-0 [scrollbar-width:none] md:mx-0 md:px-0 [&::-webkit-scrollbar]:hidden">
      <legend className="sr-only">Whose activity</legend>
      {AUTHOR_CHIPS.map((name) => (
        <FilterChip
          key={name}
          selected={value === name}
          onClick={() => {
            if (name !== value) onChange(name);
          }}
        >
          {name}
        </FilterChip>
      ))}
    </fieldset>
  );
}

/**
 * Home's Activity (J-7; Landing "end", HOM-67, RA-19(2)): the same events as
 * `/activity`'s All, the viewer's and their friends', newest first, the
 * first {@link HOME_FEED_ROWS} rows and See all. Home keeps the whose chips
 * (L47: All / You / Friends only, never the kind chips) and no Show more:
 * the rest is one tap away.
 *
 * With no friends the invite row sits under the viewer's own rows (HOM-19,
 * Landing "no-friends"); with no friends and nothing of the viewer's, it is
 * the whole section.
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
  const now = useMountedNow();
  const rows = useRows(feed.rows, viewerId, now);
  const resetting = feed.status === "resetting";

  if (rows.length === 0 && author === "All" && !resetting) {
    if (friendCount !== 0 || feed.failure !== null) return null;
    return (
      <section
        aria-labelledby="friends-heading"
        className="flex flex-col gap-2"
      >
        <SectionHead id="friends-heading" title="Activity" />
        <InviteRow />
      </section>
    );
  }

  const read = (next: AuthorChip) =>
    feed.reset({ authors: AUTHORS_OF_CHIP[next], kinds: [] }, FEED_RESET);
  const changeAuthor = (next: AuthorChip) => {
    setAuthor(next);
    void read(next);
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
      {/* FI1-12: someone with no friends has nothing to pick between. */}
      {friendCount !== 0 && (
        <AuthorChips value={author} onChange={changeAuthor} />
      )}
      {rows.length === 0 && feed.failure !== null && !resetting ? (
        <LoadErrorRow what="activity" onRetry={() => read(author)} />
      ) : author === "Friends" && friendCount === 0 && rows.length === 0 ? (
        <InviteRow />
      ) : (
        <FeedRows
          rows={rows.slice(0, HOME_FEED_ROWS)}
          busy={resetting}
          now={now}
          empty={
            author === "You"
              ? "Nothing from you yet"
              : author === "Friends"
                ? "Nothing from friends yet"
                : "Nothing here yet"
          }
        />
      )}
      {friendCount === 0 && rows.length > 0 && author !== "Friends" && (
        <InviteRow />
      )}
    </section>
  );
}

/**
 * HOM-19 (Landing "no-friends"): "Invite a friend · See what they drink and
 * rank", a card-wide button that opens the invite sheet. No chevron: it
 * opens a sheet, not a page.
 */
function InviteRow() {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button
        type="button"
        aria-haspopup="dialog"
        data-slot="invite-row"
        onClick={() => {
          feedback("press");
          setOpen(true);
        }}
        className="relative flex min-h-16 w-full items-center gap-3 rounded-md bg-card px-3 py-2.5 text-left outline-none focus-visible:outline-2 focus-visible:outline-act-ink focus-visible:outline-offset-2 active:bg-raised"
      >
        <span className="flex size-11 shrink-0 items-center justify-center rounded-sm bg-raised text-glyph">
          <PersonAdd aria-hidden strokeWidth={ICON_STROKE} className="size-5" />
        </span>
        <span className="flex min-w-0 flex-1 flex-col">
          <span className="t-head text-ink">Invite a friend</span>
          <span className="t-cap text-ink-2">See what they drink and rank</span>
        </span>
        <HapticOverlay />
      </button>
      <InviteSheet open={open} onOpenChange={setOpen} />
    </>
  );
}

/**
 * `/activity` (J-7; Shell-Home "Feed"): the whole feed, the viewer's and
 * their friends', newest first and paged. The whose chips are the board's
 * (All · You · Friends); the kind chips under them (All, Rated, Ranked, Had,
 * Added) live here alone (L47), each a server-side `kinds` filter so it
 * pages with the feed. Friends with nothing to show is the board's "Feed,
 * empty": "Nothing from friends yet", See friends.
 */
export function ActivityFeed({
  initialNodes,
  initialCursor,
  initialHasMore,
  viewerId,
  initialAuthor = "All",
  initialChip = "All",
}: {
  initialNodes: readonly FeedNode[];
  initialCursor: string | null;
  initialHasMore: boolean;
  viewerId: string;
  /** The chips the URL opened on (`activityChipsOf`, H5-118); the first page was read with them. */
  initialAuthor?: AuthorChip;
  initialChip?: ActivityChip;
}) {
  const feed = useFeed({
    initialNodes,
    initialCursor,
    initialHasMore,
    initialArgs: {
      authors: AUTHORS_OF_CHIP[initialAuthor],
      kinds: KINDS_OF_CHIP[initialChip],
    },
  });
  const [author, setAuthor] = useState<AuthorChip>(initialAuthor);
  const [chip, setChip] = useState<ActivityChip>(initialChip);
  const now = useMountedNow();
  const rows = useRows(feed.rows, viewerId, now);
  const resetting = feed.status === "resetting";

  const read = (nextAuthor: AuthorChip, nextChip: ActivityChip) =>
    feed.reset(
      { authors: AUTHORS_OF_CHIP[nextAuthor], kinds: KINDS_OF_CHIP[nextChip] },
      FEED_RESET,
    );
  const changeAuthor = (next: AuthorChip) => {
    setAuthor(next);
    void read(next, chip);
  };
  // The kind chips narrow the whose chip's feed: none picked is every kind,
  // so the page has one "All" (the whose row's), not two.
  const changeChip = (name: ActivityChip) => {
    const next = chip === name ? "All" : name;
    setChip(next);
    void read(author, next);
  };

  const empty = rows.length === 0 && !resetting;
  return (
    <div className="flex flex-col gap-3">
      <AuthorChips value={author} onChange={changeAuthor} />
      <fieldset className="-mx-4 m-0 flex min-w-0 gap-2 overflow-x-auto border-0 px-4 py-0 [scrollbar-width:none] md:mx-0 md:flex-wrap md:px-0 [&::-webkit-scrollbar]:hidden">
        <legend className="sr-only">Kind of activity</legend>
        {ACTIVITY_CHIPS.filter((name) => name !== "All").map((name) => (
          <FilterChip
            key={name}
            selected={chip === name}
            onClick={() => changeChip(name)}
          >
            {name}
          </FilterChip>
        ))}
      </fieldset>
      {empty && feed.failure !== null ? (
        <LoadError what="activity" onRetry={() => read(author, chip)} />
      ) : empty && author === "Friends" && chip === "All" ? (
        <EmptyState
          illustration={<People aria-hidden strokeWidth={ICON_STROKE} />}
          title="Nothing from friends yet"
          description="Their check-ins and rankings land here."
          action={
            <Button asChild>
              <Link href="/friends" underline="none">
                See friends
              </Link>
            </Button>
          }
        />
      ) : empty ? (
        <EmptyState
          illustration={<People aria-hidden strokeWidth={ICON_STROKE} />}
          title={chip === "All" ? "Nothing here yet" : "Nothing like that yet"}
          description="What you and your friends rate, rank, have and add shows here."
        />
      ) : (
        <FeedRows rows={rows} busy={resetting} now={now} empty="" />
      )}
      {!empty && <FeedFooter feed={feed} />}
    </div>
  );
}

/**
 * The day view (Landing "Doors", H5-29): `/activity?person=&day=`, what a
 * grouped check-in row opens — that person's check-ins on that day, one row
 * each, under a "Today · You" header. The day is the browser's calendar day,
 * so the window is worked out after mount (FR-17) and the first read waits
 * for it; a day that is no calendar day reads nothing. The server checks the
 * person is the viewer or a friend: anyone else reads an empty day.
 */
export function DayActivityFeed({
  person,
  day,
  viewerId,
}: {
  person: string;
  day: string;
  viewerId: string;
}) {
  const feed = useFeed({
    initialNodes: [],
    initialCursor: null,
    initialHasMore: false,
    initialArgs: { authors: "ALL", kinds: ["CHECKED_IN"] },
  });
  const now = useMountedNow();
  const span = now === null ? null : localDayWindow(day);
  const [asked, setAsked] = useState(false);
  const { reset } = feed;
  useEffect(() => {
    if (span === null || asked) return;
    setAsked(true);
    void reset(
      {
        authors: "ALL",
        kinds: ["CHECKED_IN"],
        authorId: person,
        during: span,
      },
      FEED_RESET,
    );
  }, [span, asked, reset, person]);
  const rows = useMemo(
    () => singleRows(feedEntriesFromNodes(feed.rows, viewerId)),
    [feed.rows, viewerId],
  );
  const loading = !asked || feed.status === "resetting";
  const who = rows[0]?.who ?? (person === viewerId ? "You" : null);
  const dayName = now === null || span === null ? "" : dayWord(span.from, now);
  const header = [dayName, who].filter(
    (part): part is string => part !== null && part !== "",
  );

  if (now !== null && span === null) {
    return (
      <EmptyState
        illustration={<People aria-hidden strokeWidth={ICON_STROKE} />}
        title="Nothing on that day"
        description="This link names no day we can show."
      />
    );
  }
  return (
    <div className="flex flex-col gap-3">
      {header.length > 0 && (
        <h2 className="t-head m-0 text-ink" data-slot="day-view-head">
          {header.join(" · ")}
        </h2>
      )}
      {loading ? (
        <FeedSkeleton />
      ) : rows.length === 0 && feed.failure !== null ? (
        <LoadError
          what="activity"
          onRetry={() =>
            span === null
              ? undefined
              : void reset(
                  {
                    authors: "ALL",
                    kinds: ["CHECKED_IN"],
                    authorId: person,
                    during: span,
                  },
                  FEED_RESET,
                )
          }
        />
      ) : rows.length === 0 ? (
        <EmptyState
          illustration={<People aria-hidden strokeWidth={ICON_STROKE} />}
          title="Nothing on that day"
          description="Check-ins from that day show here."
        />
      ) : (
        <FeedRows rows={rows} busy={false} now={now} empty="" />
      )}
      {!loading && rows.length > 0 && <FeedFooter feed={feed} />}
    </div>
  );
}

/** The rows in their card, newest first; `empty` when a chip leaves none. */
function FeedRows({
  rows,
  busy,
  now,
  empty,
}: {
  rows: readonly FeedRow[];
  busy: boolean;
  now: number | null;
  empty: string;
}) {
  if (rows.length === 0) {
    if (busy) return <FeedSkeleton />;
    return empty === "" ? null : (
      <p className="t-cap m-0 py-4 text-center text-ink-3">{empty}</p>
    );
  }
  return (
    <ActivityList aria-busy={busy || undefined}>
      {rows.map((row) => (
        <li key={row.id}>
          <FeedRowItem
            row={row}
            day={now === null ? "" : dayWord(row.timestamp, now)}
          />
        </li>
      ))}
    </ActivityList>
  );
}

/**
 * Landing "feed-error" (for the page owner to compose when Home's first read
 * of the feed fails): the Activity head and the shared error frame, "Couldn't
 * load activity" with Try again, which reads the page again.
 */
export function ActivityLoadError() {
  const router = useRouter();
  return (
    <section aria-labelledby="friends-heading" className="flex flex-col gap-2">
      <SectionHead id="friends-heading" title="Activity" />
      <LoadError what="activity" boxed onRetry={() => router.refresh()} />
    </section>
  );
}

/**
 * Landing "feed-loading": the Activity head over skeleton rows. `quiet`
 * inside a page's loading shell (H5-129), whose own status line already
 * says the page is loading: one live region per wait, not two.
 */
export function ActivityLoading({ quiet = false }: { quiet?: boolean }) {
  return (
    <section aria-labelledby="friends-heading" className="flex flex-col gap-2">
      <SectionHead id="friends-heading" title="Activity" />
      <FeedSkeleton quiet={quiet} />
    </section>
  );
}

/** Skeleton rows in the card. */
function FeedSkeleton({ quiet = false }: { quiet?: boolean }) {
  return (
    <div
      {...(quiet
        ? { "aria-hidden": true }
        : { role: "status", "aria-label": "Loading activity" })}
      className="flex flex-col overflow-hidden rounded-md bg-card"
    >
      {[0, 1, 2].map((n) => (
        <div key={n} className="flex items-center gap-3 px-3 py-3">
          <Skeleton className="size-14 shrink-0 rounded-sm" />
          <div className="flex flex-1 flex-col gap-1.5">
            <Skeleton className="h-3 w-1/3" />
            <Skeleton className="h-4 w-3/4" />
            <Skeleton className="h-3 w-1/4" />
          </div>
        </div>
      ))}
    </div>
  );
}

/** The load-more failure line and "Show more" (`/activity` only). */
function FeedFooter({ feed }: { feed: ReturnType<typeof useFeed> }) {
  return (
    <>
      {feed.failure !== null && (
        <LoadErrorRow what="more activity" onRetry={() => feed.loadMore()} />
      )}
      {feed.hasNextPage && feed.failure === null && (
        <ShowMore
          pending={feed.status === "loadingMore"}
          disabled={!feed.canLoadMore}
          onClick={() => void feed.loadMore()}
        />
      )}
    </>
  );
}

const VERB_GLYPH = {
  "checked-in": Check,
  rated: Star,
  added: Add,
  ranked: Ranked,
} as const satisfies Record<FeedVerb, unknown>;

/** The thumb: the newest thing's photo, else its kind's glyph. */
function Thumb({ row }: { row: FeedRow }) {
  const [first] = row.entries;
  if (first === undefined) return null;
  if (first.itemImageUrl) {
    return (
      <Image
        src={first.itemImageUrl}
        alt=""
        fill
        sizes="56px"
        placeholder={getNextPlaceholder(first.itemPlaceholder)}
        className="object-cover"
      />
    );
  }
  // A Made-it log (L08): the recipe stands for the item (H-13).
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
    <Glyph
      aria-hidden
      data-thumb={kind}
      strokeWidth={ICON_STROKE}
      className="size-6 text-glyph"
    />
  );
}

/** The meta line: the verdict, the day, where. */
function Meta({ row, day }: { row: FeedRow; day: string }) {
  const { verdict } = row;
  const facts = [day, row.where].filter(
    (part): part is string => part !== null && part !== "",
  );
  if (verdict === null && facts.length === 0) return null;
  return (
    <>
      {verdict?.kind === "stars" && (
        <Stars
          value={verdict.value}
          size="sm"
          tone={verdict.own ? "owner" : "other"}
          className="shrink-0"
        />
      )}
      {verdict?.kind === "rank" &&
        (verdict.band === null ? (
          <span className="t-head tabular shrink-0 text-ink">
            #{verdict.rank}
          </span>
        ) : (
          <RankChip rank={verdict.rank} band={verdict.band} />
        ))}
      {facts.length > 0 && (
        <span className="tabular min-w-0 truncate">{facts.join(" · ")}</span>
      )}
    </>
  );
}

/**
 * One row: the whole row is the link to the thing (or, for a day's
 * check-ins, to the newest of them, until the day view exists); a friend's
 * single row ends in the bookmark, every other in a chevron.
 */
function FeedRowItem({ row, day }: { row: FeedRow; day: string }) {
  const Verb = VERB_GLYPH[row.verb];
  const [single] = row.entries.length === 1 ? row.entries : [];
  return (
    <ActivityRow
      thumb={<Thumb row={row} />}
      badge={<Verb aria-hidden strokeWidth={ICON_STROKE} />}
      eyebrow={row.eyebrow}
      title={
        row.href === "" ? (
          row.title
        ) : (
          <PressLink
            href={row.href}
            overlay
            aria-label={rowLabel(row, day)}
            className="text-ink"
          >
            {row.title}
          </PressLink>
        )
      }
      meta={<Meta row={row} day={day} />}
      trailing={
        row.save !== null && single !== undefined ? (
          <WantToTryButton
            target={row.save.target}
            saved={row.save.saved}
            name={single.itemName}
          />
        ) : row.href === "" ? undefined : (
          <ChevronRight
            aria-hidden
            strokeWidth={ICON_STROKE}
            className="mr-2 size-5 text-glyph"
          />
        )
      }
    />
  );
}
