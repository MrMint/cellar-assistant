import type { Metadata } from "next";
import { Page } from "@/components/app/Page";
import {
  AUTHORS_OF_CHIP,
  activityChipsOf,
  KINDS_OF_CHIP,
} from "@/components/home/activity-chips";
import { ActivityFeed, DayActivityFeed } from "@/components/home/FriendsFeed";
import {
  FEED_PAGE_SIZE,
  HomeFriendsFeedQuery,
} from "@/components/home/queries";
import { apiServerQuery } from "@/lib/api/urql-server";
import { getViewerId } from "@/utilities/auth-server";
import { ActivityBar, ActivityDesktopHeader } from "./ActivityBar";

export const metadata: Metadata = { title: "Activity" };

/**
 * `/activity` (J-7 back end; HOM-19, PAR-1, O-5): the viewer's and their
 * friends' activity in one feed (`friendsFeed(authors: ALL)`, MC-feed),
 * newest first and paged, under the kind chips. Home's feed is this feed's
 * All (RA-19(2)) and its "See all" opens it. The first page is read here; the
 * client pages on and re-reads when a chip changes.
 *
 * `me` is null for a session that ended between the `(authenticated)`
 * layout's check and this read: a message, not a throw (as `/want-to-try`).
 */
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const DAY = /^\d{4}-\d{2}-\d{2}$/;

/** `?person=<uuid>&day=yyyy-mm-dd`, or null when either is missing or malformed. */
const dayViewOf = (params: {
  person?: string | string[];
  day?: string | string[];
}): { person: string; day: string } | null => {
  const { person, day } = params;
  return typeof person === "string" &&
    typeof day === "string" &&
    UUID.test(person) &&
    DAY.test(day)
    ? { person, day }
    : null;
};

export default async function ActivityPage({
  searchParams,
}: {
  searchParams: Promise<{
    person?: string | string[];
    day?: string | string[];
    who?: string | string[];
    kind?: string | string[];
  }>;
}) {
  const params = await searchParams;
  // H5-29: a grouped check-in row's day view. The day is the browser's, so
  // the read happens on the client after mount. From `md` up the day opens
  // in the pane beside the whole list instead (Home-desktop `activity`).
  const dayView = dayViewOf(params);
  // H5-118: `?who=you&kind=had` opens the page on those chips (Me's
  // check-ins tile), and the first page is read with them.
  const { author, chip } = activityChipsOf(params);
  const [viewerId, data] = await Promise.all([
    getViewerId(),
    apiServerQuery(HomeFriendsFeedQuery, {
      first: FEED_PAGE_SIZE,
      after: null,
      authors: AUTHORS_OF_CHIP[author],
      kinds: [...KINDS_OF_CHIP[chip]],
    }),
  ]);
  const feed = data.me?.friendsFeed;
  const list =
    feed === undefined ? (
      <p className="t-body text-ink-2">
        Your session has expired for this part of the app. Sign in again to see
        your activity.
      </p>
    ) : (
      <ActivityFeed
        initialNodes={feed.edges.map((edge) => edge.node)}
        initialCursor={feed.pageInfo.endCursor ?? null}
        initialHasMore={feed.pageInfo.hasNextPage}
        viewerId={viewerId}
        initialAuthor={author}
        initialChip={chip}
        openDay={dayView}
      />
    );

  if (dayView !== null) {
    return (
      <Page className="md:mx-0 md:px-4">
        <ActivityDesktopHeader />
        <div className="contents md:hidden">
          <ActivityBar parent="/activity" backLabel="Back to Activity" />
          <DayActivityFeed
            person={dayView.person}
            day={dayView.day}
            viewerId={viewerId}
          />
        </div>
        <div className="hidden md:contents">{list}</div>
      </Page>
    );
  }

  return (
    <Page className="md:mx-0 md:px-4">
      {/* Shell-Home "Feed" (F-137): Back on its own row, the large title
          under it; scrolled, the Back row pins as "‹ Activity" (F-184).
          From `md` the desktop header says it (Home-desktop `activity`). */}
      <ActivityDesktopHeader />
      <ActivityBar parent="/" backLabel="Back to Home" />
      {list}
    </Page>
  );
}
