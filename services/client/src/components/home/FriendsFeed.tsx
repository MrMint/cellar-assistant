"use client";

import { useRouter } from "next/navigation";
import {
  type MouseEvent,
  type ReactNode,
  type Ref,
  type RefObject,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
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
import {
  type KeyGroup,
  useAppKey,
  usePageKeys,
} from "@/components/app/overlays/app-keys";
import { DesktopPane } from "@/components/app/overlays/DesktopPane";
import {
  type ListSelection,
  useListSelection,
} from "@/components/app/overlays/list-selection";
import { ActivityList, ActivityRow } from "@/components/app/parts/ActivityItem";
import { Photo } from "@/components/app/parts/Photo";
import { RankChip } from "@/components/app/parts/Rank";
import { Stars } from "@/components/app/parts/Stars";
import { ShowMore } from "@/components/app/ShowMore";
import { itemTypeTokens } from "@/components/app/TypeChip";
import { useNavigate } from "@/components/app/useNavigate";
import type { ApiItemType } from "@/components/cellar-api/itemTypes";
import { InviteSheet } from "@/components/share/InviteFriendsCard";
import { LoadError, LoadErrorRow } from "@/components/shell/ShellMessage";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { WantToTryButton } from "@/components/want-to-try/WantToTryButton";
import { breakpointUp, useMediaQuery } from "@/hooks/useMediaQuery";
import { useReread } from "@/hooks/useReread";
import type { ApiFailure, ApiResult } from "@/lib/api/result";
import { now as clockNow } from "@/lib/clock";
import { feedback, HapticOverlay } from "@/lib/feedback";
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
  chipLabel,
  dayPaneHead,
  dayViewHref,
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
  HOME_FEED_ROWS_DESKTOP,
  isDayRow,
  KINDS_OF_CHIP,
  localDay,
  localDayWindow,
  rowLabel,
  singleRows,
  timeOfDay,
  utcDay,
} from "./feed";
import { SEE_ALL_CLASS, SectionHead, SeeAllChevron } from "./HomeLayout";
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

/** From `md` up: the selection, the keys and the 440 pane (DSA-13). */
const useDesktop = () => useMediaQuery(breakpointUp("md"));

const rowId = (row: FeedRow): string => row.id;

/** Home's own keys beside the list's (Home-desktop § Keys). */
export const HOME_ACTIVITY_KEYS: KeyGroup = {
  title: "Activity on Home",
  rows: [
    { keys: "A", does: "All activity" },
    { keys: "B", does: "Save the selected friend's item to Want to try" },
  ],
};

/**
 * Home's list keys (F-264, FR-2): Home has no pane, so Enter goes to the
 * row's page, as the board's sheet says ("Go to its page"). O does too, but
 * one meaning is listed once (DESK-36).
 */
export const HOME_LIST_KEYS: KeyGroup = {
  title: "In the list",
  rows: [
    { keys: "J K", does: "Next, previous" },
    { keys: "Enter", does: "Open the page" },
    { keys: "Esc", does: "Clear the selection" },
  ],
};

/** `/activity`'s own keys beside the list's (Home-desktop § Keys). */
export const ACTIVITY_PAGE_KEYS: KeyGroup = {
  title: "On Activity",
  rows: [{ keys: "[ ]", does: "Previous, next tab" }],
};

/**
 * B on Home (Home-desktop § Keys): save the selected friend's item to Want
 * to try, through the row's own bookmark, so it is the same write as a
 * click. Only a friend's single row has the bookmark, and B never takes a
 * saved item off the list: true when it pressed the bookmark.
 */
export const saveSelectedRow = (
  list: HTMLElement | null,
  row: FeedRow | undefined,
): boolean => {
  if (list === null || row === undefined || row.save === null) return false;
  const bookmark = list.querySelector<HTMLButtonElement>(
    `[data-feed-row="${CSS.escape(row.id)}"] button[aria-pressed]`,
  );
  if (bookmark === null || bookmark.getAttribute("aria-pressed") === "true") {
    return false;
  }
  bookmark.click();
  return true;
};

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
  more: boolean,
  fold = true,
) =>
  useMemo(() => {
    const entries = feedEntriesFromNodes(nodes, viewerId);
    return fold
      ? groupRows(entries, now === null ? utcDay : localDay, more)
      : singleRows(entries);
  }, [nodes, viewerId, now, more, fold]);

/** How many pages in a row the feed reads by itself (FRESH-25). */
const MAX_FILL_PAGES = 5;

/**
 * Reads on while folding leaves fewer rows than `want`: a page can be one
 * long list's rankings, one row, with everything else behind it. Returns
 * what starts the page count again, for a tap that asks for more.
 */
const useFill = (
  feed: ReturnType<typeof useFeed>,
  rows: number,
  want: number,
): (() => void) => {
  const pages = useRef(0);
  const { canLoadMore, failure, loadMore } = feed;
  useEffect(() => {
    if (rows >= want || !canLoadMore || failure !== null) return;
    if (pages.current >= MAX_FILL_PAGES) return;
    pages.current += 1;
    void loadMore();
  }, [rows, want, canLoadMore, failure, loadMore]);
  return useCallback(() => {
    pages.current = 0;
  }, []);
};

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
  follow,
}: {
  initialNodes: readonly FeedNode[];
  initialCursor: string | null;
  initialHasMore: boolean;
  initialArgs: FeedArgs;
  /** A newer first page of `initialArgs`, once there is one to take (R-408). */
  follow?: Seed;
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
    initial: follow ?? {
      rows: initialNodes,
      endCursor: initialCursor,
      hasNextPage: initialHasMore,
    },
    initialArgs,
    followInitial: follow !== undefined,
  });

type Seed = Page<FeedNode>;

/** As the server reads Home's first page. */
const HOME_FIRST_PAGE = { first: FEED_PAGE_SIZE, after: null };
/** The feed is asked for again at most this often. */
const CHECK_MS = 5000;

/**
 * R-522: Home stays mounted behind the other pages, and open behind other
 * apps, so what was done on another device isn't in it. Its first page is read
 * again when it is shown again and when the app comes back to the front. It
 * answers the newest one there is; the same rows are the same object, so
 * nothing on screen moves for them.
 */
const useCheckedSeed = (page: Seed): Seed => {
  const reread = useReread(HomeFriendsFeedQuery, HOME_FIRST_PAGE);
  const [read, setRead] = useState<{ over: Seed; seed: Seed } | null>(null);
  const newest = read !== null && read.over === page ? read.seed : page;
  const latest = useRef({ page, newest });
  latest.current = { page, newest };
  const shown = useRef(false);
  const checked = useRef(Number.NEGATIVE_INFINITY);
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const check = () => {
      if (document.visibilityState === "hidden" || timer !== undefined) return;
      timer = setTimeout(
        () => {
          timer = undefined;
          checked.current = performance.now();
          const over = latest.current.page;
          void reread().then((data) => {
            const feed = data?.me?.friendsFeed;
            // A read of the page that came meanwhile is newer.
            if (feed === undefined || latest.current.page !== over) return;
            const seed: Seed = {
              rows: feed.edges.map((edge) => edge.node),
              endCursor: feed.pageInfo.endCursor ?? null,
              hasNextPage: feed.pageInfo.hasNextPage,
            };
            if (
              JSON.stringify(seed.rows) !==
              JSON.stringify(latest.current.newest.rows)
            )
              setRead({ over, seed });
          });
        },
        Math.max(0, checked.current + CHECK_MS - performance.now()),
      );
    };
    // Its effects run again each time it is shown; the first time, the page
    // has just been read.
    if (shown.current) check();
    shown.current = true;
    document.addEventListener("visibilitychange", check);
    window.addEventListener("focus", check);
    return () => {
      clearTimeout(timer);
      document.removeEventListener("visibilitychange", check);
      window.removeEventListener("focus", check);
    };
  }, [reread]);
  return newest;
};

/**
 * R-408: the server's newest first page, as the page is read again after
 * something was done. Not while the person has scrolled into the list: its
 * rows would move under them, so it waits until its head is back in sight.
 */
const useNewestSeed = (
  rows: readonly FeedNode[],
  endCursor: string | null,
  hasNextPage: boolean,
): { seed: Seed; head: RefObject<HTMLElement | null> } => {
  const page = useMemo<Seed>(
    () => ({ rows, endCursor, hasNextPage }),
    [rows, endCursor, hasNextPage],
  );
  const newest = useCheckedSeed(page);
  const [seed, setSeed] = useState(newest);
  const head = useRef<HTMLElement>(null);
  useEffect(() => {
    if (seed === newest) return;
    const take = () => {
      if ((head.current?.getBoundingClientRect().top ?? 0) < 0) return false;
      setSeed(newest);
      return true;
    };
    if (take()) return;
    const scrolled = () => {
      if (take()) stop();
    };
    const stop = () => window.removeEventListener("scroll", scrolled, true);
    // Captured: whichever element scrolls.
    window.addEventListener("scroll", scrolled, {
      capture: true,
      passive: true,
    });
    return stop;
  }, [seed, newest]);
  return { seed, head };
};

/**
 * The whose chips (O-5, L47): All, You, Friends, 44 tall, one picked. Home
 * and `/activity` draw the same row; `/activity` folds its kind chips into
 * it after a rule (F-196, FR-17: the board draws one row).
 */
function AuthorChips({
  value,
  onChange,
  legend = "Whose activity",
  children,
}: {
  value: AuthorChip;
  onChange: (next: AuthorChip) => void;
  legend?: string;
  /** More chips in the same row (`/activity`'s kinds). */
  children?: ReactNode;
}) {
  return (
    <fieldset className="-mx-4 m-0 flex min-w-0 gap-2 overflow-x-auto border-0 px-4 py-0 [scrollbar-width:none] md:mx-0 md:px-0 [&::-webkit-scrollbar]:hidden">
      <legend className="sr-only">{legend}</legend>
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
      {children !== undefined && (
        <>
          <span
            aria-hidden
            data-slot="chip-rule"
            className="mx-1 h-6 w-px shrink-0 self-center bg-rule"
          />
          {children}
        </>
      )}
    </fieldset>
  );
}

/**
 * What Home asks for under each whose chip. One object each, not one a render:
 * a refresh keeps the pages read for the same arguments (R-429).
 */
const HOME_ARGS: Record<AuthorChip, FeedArgs> = {
  All: { authors: AUTHORS_OF_CHIP.All, kinds: [] },
  You: { authors: AUTHORS_OF_CHIP.You, kinds: [] },
  Friends: { authors: AUTHORS_OF_CHIP.Friends, kinds: [] },
};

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
  const [author, setAuthor] = useState<AuthorChip>("All");
  const { seed, head } = useNewestSeed(
    initialNodes,
    initialCursor,
    initialHasMore,
  );
  // Only what came while everyone was shown: going back to All reads anew.
  const [follow, setFollow] = useState(seed);
  const feed = useFeed({
    initialNodes,
    initialCursor,
    initialHasMore,
    initialArgs: HOME_ARGS.All,
    follow,
  });
  const now = useMountedNow();
  const rows = useRows(feed.rows, viewerId, now, feed.hasNextPage);
  const refill = useFill(feed, rows.length, HOME_FEED_ROWS);
  // The server's page is everyone's: a narrower one is read again itself.
  const { reset } = feed;
  const seen = useRef(seed);
  useEffect(() => {
    if (seen.current === seed) return;
    seen.current = seed;
    refill();
    if (author === "All") setFollow(seed);
    else {
      void reset(HOME_ARGS[author], { fresh: true });
    }
  }, [seed, author, refill, reset]);
  const resetting = feed.status === "resetting";
  const desktop = useDesktop();
  const navigate = useNavigate();
  const shown = useMemo(
    () => rows.slice(0, desktop ? HOME_FEED_ROWS_DESKTOP : HOME_FEED_ROWS),
    [rows, desktop],
  );
  // Home-desktop `home-select`: J and K move a selection through the rows;
  // Enter and O go to the row's page (Home has no pane: a day's check-ins
  // go to Activity with that day open).
  const go = (row: FeedRow) => {
    if (row.href !== "") navigate.push(row.href);
  };
  const closePane = useRef(() => {});
  const selection = useListSelection({
    items: shown,
    getId: rowId,
    enabled: desktop && shown.length > 0,
    onOpen: (row) => {
      closePane.current();
      go(row);
    },
    onOpenPage: go,
    keys: HOME_LIST_KEYS,
  });
  closePane.current = selection.closePane;
  const list = useRef<HTMLDivElement>(null);
  useAppKey("a", () => {
    if (!desktop) return false;
    navigate.push("/activity");
  });
  useAppKey("b", () => {
    if (!desktop) return false;
    return saveSelectedRow(list.current, selection.selected);
  });
  usePageKeys(desktop ? HOME_ACTIVITY_KEYS : null);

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

  const read = (next: AuthorChip) => {
    refill();
    return feed.reset(HOME_ARGS[next], FEED_RESET);
  };
  const changeAuthor = (next: AuthorChip) => {
    setAuthor(next);
    void read(next);
  };

  return (
    <section
      ref={head}
      aria-labelledby="friends-heading"
      className="flex flex-col gap-2"
    >
      <SectionHead
        id="friends-heading"
        title="Activity"
        action={
          // From `md`, "See all activity" under the rows is the one (V3-31).
          <PressLink
            href="/activity"
            className={cn(SEE_ALL_CLASS, rows.length > 0 && "md:hidden")}
          >
            See all
            <SeeAllChevron />
          </PressLink>
        }
      />
      {/* FI1-12: someone with no friends has nothing to pick between.
          Home-desktop draws no chips over Home's Activity: they are
          Activity's own. */}
      {friendCount !== 0 && (
        <div className="md:hidden">
          <AuthorChips value={author} onChange={changeAuthor} />
        </div>
      )}
      {rows.length === 0 && feed.failure !== null && !resetting ? (
        <LoadErrorRow what="activity" onRetry={() => read(author)} />
      ) : author === "Friends" && friendCount === 0 && rows.length === 0 ? (
        <InviteRow />
      ) : (
        <FeedRows
          rows={shown}
          busy={resetting}
          now={now}
          selection={desktop ? selection : undefined}
          listRef={list}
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
      {/* Home-desktop `home-more`: under the rows, See all activity. */}
      {rows.length > 0 && (
        <Button
          variant="outline"
          asChild
          className="mt-1 hidden w-full md:inline-flex"
        >
          <PressLink href="/activity" data-slot="see-all-activity">
            See all activity
          </PressLink>
        </Button>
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
        className="relative flex min-h-16 w-full items-center gap-3 rounded-md bg-card px-3 py-2.5 text-left outline-none focus-visible:outline-2 focus-visible:outline-solid focus-visible:outline-act-ink focus-visible:outline-offset-2 active:bg-raised"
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
 * (All · You · Friends); the kind chips under them (All, Rated, Ranked, Checked
 * in, Added) live here alone (L47), each a server-side `kinds` filter so it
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
  openDay = null,
}: {
  initialNodes: readonly FeedNode[];
  initialCursor: string | null;
  initialHasMore: boolean;
  viewerId: string;
  /** The chips the URL opened on (`activityChipsOf`, H5-118); the first page was read with them. */
  initialAuthor?: AuthorChip;
  initialChip?: ActivityChip;
  /**
   * `?person=&day=` from `md` up: the list, with that day's grouped row
   * selected and open in the pane (Home-desktop `activity`).
   */
  openDay?: { readonly person: string; readonly day: string } | null;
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
  const rows = useRows(
    feed.rows,
    viewerId,
    now,
    feed.hasNextPage,
    chip !== "Rated",
  );
  const resetting = feed.status === "resetting";
  const [want, setWant] = useState(HOME_FEED_ROWS);
  const refill = useFill(feed, rows.length, want);
  const showMore = () => {
    refill();
    setWant(rows.length + HOME_FEED_ROWS);
    void feed.loadMore();
  };

  const read = (nextAuthor: AuthorChip, nextChip: ActivityChip) => {
    refill();
    setWant(HOME_FEED_ROWS);
    return feed.reset(
      { authors: AUTHORS_OF_CHIP[nextAuthor], kinds: KINDS_OF_CHIP[nextChip] },
      FEED_RESET,
    );
  };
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

  // DSA-13 (Home-desktop `activity`): from `md` the rows are a list with a
  // selection and the 440 pane. J and K move; Enter opens the pane (a day's
  // check-ins, or the one thing), a second Enter or O its page; a click on a
  // grouped row opens the pane, on any other row its page.
  const desktop = useDesktop();
  const navigate = useNavigate();
  const go = (row: FeedRow) => {
    if (row.href !== "") navigate.push(row.href);
  };
  const selection = useListSelection({
    items: rows,
    getId: rowId,
    enabled: desktop && rows.length > 0,
    onOpenPage: go,
  });
  useAppKey("[", () => {
    if (!desktop) return false;
    changeAuthor(stepChip(author, -1));
  });
  useAppKey("]", () => {
    if (!desktop) return false;
    changeAuthor(stepChip(author, 1));
  });
  usePageKeys(desktop ? ACTIVITY_PAGE_KEYS : null);
  // A cold `?person=&day=` on a desktop: once the rows are on local days,
  // open that day's row in the pane, once.
  const [dayOpened, setDayOpened] = useState(openDay === null);
  const { openPane } = selection;
  useEffect(() => {
    if (dayOpened || !desktop || now === null || openDay === null) return;
    setDayOpened(true);
    const href = dayViewHref(openDay.person, openDay.day);
    const row = rows.find((r) => isDayRow(r) && r.href === href);
    if (row !== undefined) openPane(row.id);
  }, [dayOpened, desktop, now, openDay, rows, openPane]);
  const index =
    selection.selectedId === null
      ? -1
      : rows.findIndex((row) => row.id === selection.selectedId);

  const empty = rows.length === 0 && !resetting;
  return (
    <div className="flex flex-col gap-3 md:max-w-180">
      <AuthorChips
        value={author}
        onChange={changeAuthor}
        legend="Filter activity"
      >
        {ACTIVITY_CHIPS.filter((name) => name !== "All").map((name) => (
          <FilterChip
            key={name}
            selected={chip === name}
            onClick={() => changeChip(name)}
          >
            {chipLabel(name)}
          </FilterChip>
        ))}
      </AuthorChips>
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
          description="What you and your friends rate, rank, check in and add shows here."
        />
      ) : (
        <FeedRows
          rows={rows}
          busy={resetting}
          now={now}
          empty=""
          selection={desktop ? selection : undefined}
          opensPane={isDayRow}
        />
      )}
      {!empty && <FeedFooter feed={feed} onMore={showMore} />}
      {desktop && selection.selected !== undefined && (
        <ActivityPane
          row={selection.selected}
          now={now}
          open={selection.paneOpen}
          onClose={selection.closePane}
          onPrevious={index > 0 ? selection.previous : undefined}
          onNext={index < rows.length - 1 ? selection.next : undefined}
          onExpand={() => {
            if (selection.selected !== undefined) go(selection.selected);
          }}
        />
      )}
    </div>
  );
}

/** The whose chip `step` along (`[` and `]`), held at the ends. */
export const stepChip = (current: AuthorChip, step: 1 | -1): AuthorChip => {
  const at = AUTHOR_CHIPS.indexOf(current);
  return (
    AUTHOR_CHIPS[Math.min(Math.max(at + step, 0), AUTHOR_CHIPS.length - 1)] ??
    current
  );
};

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
  selection,
  opensPane,
  listRef,
}: {
  rows: readonly FeedRow[];
  busy: boolean;
  now: number | null;
  empty: string;
  /** From `md` up: the list's selection (MC-sel). */
  selection?: ListSelection<FeedRow>;
  /** The rows a click opens in the pane rather than going to their page. */
  opensPane?: (row: FeedRow) => boolean;
  listRef?: Ref<HTMLDivElement>;
}) {
  if (rows.length === 0) {
    if (busy) return <FeedSkeleton />;
    return empty === "" ? null : (
      <p className="t-cap m-0 py-4 text-center text-ink-3">{empty}</p>
    );
  }
  return (
    <div ref={listRef} className="contents">
      <ActivityList aria-busy={busy || undefined}>
        {rows.map((row) => {
          const props = selection?.rowProps(row.id);
          const selected = props?.["aria-selected"] === true;
          return (
            <li
              key={row.id}
              ref={props?.ref}
              data-feed-row={row.id}
              data-selected={props?.["data-selected"]}
              aria-current={selected || undefined}
              // Home-desktop `home-hover` and `home-select`: `raised` under
              // the pointer; the selection is a 2 px `act-ink` ring.
              className="relative hover:bg-raised data-selected:ring-2 data-selected:ring-act-ink data-selected:ring-inset"
            >
              <FeedRowItem
                row={row}
                day={now === null ? "" : dayWord(row.timestamp, now)}
                onOpen={
                  selection !== undefined && opensPane?.(row) === true
                    ? () => selection.openPane(row.id)
                    : undefined
                }
              />
            </li>
          );
        })}
      </ActivityList>
    </div>
  );
}

/**
 * The 440 pane on `/activity` (Home-desktop `activity`, DSA-13): a grouped
 * row's day ("Today · You", "2 check-ins", where, one row each), or the one
 * thing a single row names, with Open page.
 */
function ActivityPane({
  row,
  now,
  open,
  onClose,
  onPrevious,
  onNext,
  onExpand,
}: {
  row: FeedRow;
  now: number | null;
  open: boolean;
  onClose: () => void;
  onPrevious?: () => void;
  onNext?: () => void;
  onExpand: () => void;
}) {
  const day = isDayRow(row);
  const head = day && now !== null ? dayPaneHead(row, now) : null;
  const [single] = row.entries;
  const note =
    single === undefined || day
      ? null
      : single.kind === "drank"
        ? single.note
        : single.kind === "reviewed"
          ? single.reviewText
          : null;
  const save = !day && single !== undefined ? row.save : null;
  return (
    <DesktopPane
      open={open}
      onClose={onClose}
      // A day's pane takes the slim head (FR-8, F-63): "Today · You" in
      // the head, no photo. One thing keeps its photo only when it has one;
      // a glyph never fills the 320 head (F-197).
      title={head?.eyebrow ?? row.title}
      photo={
        day || !single?.itemImageUrl ? undefined : (
          <span className="absolute inset-0 flex items-center justify-center">
            <Thumb row={row} />
          </span>
        )
      }
      onPrevious={onPrevious}
      onNext={onNext}
      onExpand={!day && row.href !== "" ? onExpand : undefined}
      className="fixed top-19 right-0 bottom-0 z-20 h-auto"
    >
      {day ? (
        <>
          <div className="flex flex-col gap-1">
            <h2 className="t-screen m-0 text-ink">{head?.title}</h2>
            {head !== null && head.places !== "" && (
              <p className="t-cap m-0 text-ink-2">{head.places}</p>
            )}
          </div>
          <ActivityList aria-label={head?.title ?? row.title}>
            {singleRows(row.sources).map((entry) => (
              <li key={entry.id}>
                <PaneEntryRow row={entry} />
              </li>
            ))}
          </ActivityList>
        </>
      ) : (
        <div className="flex flex-col gap-1">
          <p className="t-cap m-0 text-ink-2">{row.eyebrow}</p>
          <h2 className="t-screen m-0 text-ink">{row.title}</h2>
          <p className="t-cap m-0 flex min-w-0 items-center gap-1.5 text-ink-2">
            <Meta
              row={row}
              day={now === null ? "" : dayWord(row.timestamp, now)}
            />
          </p>
          {note !== null && note !== "" && (
            <p className="t-quote m-0 text-ink">“{note}”</p>
          )}
          {/* W-a-13 (F-64): more than the row — Want to try, in words, and
              the page as a link, not only the head's expand. */}
          {(save !== null || row.href !== "") && (
            <div
              data-slot="activity-pane-actions"
              className="mt-3 flex flex-wrap gap-2"
            >
              {save !== null && single !== undefined && (
                <WantToTryButton
                  variant="button"
                  target={save.target}
                  saved={save.saved}
                  name={single.itemName}
                />
              )}
              {row.href !== "" && (
                <Button asChild variant="outline">
                  <Link href={row.href} underline="none">
                    Open page
                    <ChevronRight aria-hidden strokeWidth={ICON_STROKE} />
                  </Link>
                </Button>
              )}
            </div>
          )}
        </div>
      )}
    </DesktopPane>
  );
}

/**
 * One check-in in the day pane: "7:53 PM · Kettle & Kiln Coffee", the name
 * (a link to it), and its stars with the note, else its kind.
 */
function PaneEntryRow({ row }: { row: FeedRow }) {
  const [entry] = row.entries;
  const [source] = row.sources;
  if (entry === undefined) return null;
  const note = entry.kind === "drank" ? entry.note : null;
  const kind = isItemType(entry.itemType)
    ? itemTypeTokens[entry.itemType].label
    : null;
  const eyebrow = [timeOfDay(entry.timestamp), source?.place ?? null]
    .filter((part): part is string => part !== null && part !== "")
    .join(" · ");
  return (
    <ActivityRow
      thumb={<Thumb row={row} />}
      eyebrow={eyebrow}
      title={
        row.href === "" ? (
          row.title
        ) : (
          <PressLink href={row.href} overlay className="text-ink">
            {row.title}
          </PressLink>
        )
      }
      meta={
        <>
          {row.verdict?.kind === "stars" && (
            <Stars
              value={row.verdict.value}
              size="sm"
              tone={row.verdict.own ? "owner" : "other"}
              className="shrink-0"
            />
          )}
          {note !== null && note !== "" ? (
            <span className="min-w-0 truncate">“{note}”</span>
          ) : (
            kind !== null && <span className="min-w-0 truncate">{kind}</span>
          )}
        </>
      }
      trailing={
        // A friend's thing keeps its Want to try here too (F-195): the
        // phone's day view and the single-item pane offer it.
        row.save !== null ? (
          <WantToTryButton
            target={row.save.target}
            saved={row.save.saved}
            name={entry.itemName}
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
function FeedFooter({
  feed,
  onMore = () => void feed.loadMore(),
}: {
  feed: ReturnType<typeof useFeed>;
  onMore?: () => void;
}) {
  return (
    <>
      {feed.failure !== null && (
        <LoadErrorRow what="more activity" onRetry={() => feed.loadMore()} />
      )}
      {feed.hasNextPage && feed.failure === null && (
        <ShowMore
          pending={feed.status === "loadingMore"}
          disabled={!feed.canLoadMore}
          onClick={onMore}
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
    <Photo
      url={first.itemImageUrl}
      fallback={
        <Glyph
          aria-hidden
          data-thumb={kind}
          strokeWidth={ICON_STROKE}
          className="size-6 text-glyph"
        />
      }
      sizes="56px"
      placeholder={getNextPlaceholder(first.itemPlaceholder)}
      className="object-cover"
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
function FeedRowItem({
  row,
  day,
  onOpen,
}: {
  row: FeedRow;
  day: string;
  /** A click opens the pane rather than the page (a grouped row, desktop). */
  onOpen?: () => void;
}) {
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
            onClick={
              onOpen === undefined
                ? undefined
                : (event: MouseEvent<HTMLAnchorElement>) => {
                    // ⌘ or Ctrl keeps the browser's new tab.
                    if (event.metaKey || event.ctrlKey) return;
                    event.preventDefault();
                    onOpen();
                  }
            }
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
