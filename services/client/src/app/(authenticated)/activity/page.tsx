import type { Metadata } from "next";
import { AppBar } from "@/components/app/AppBar";
import { Page } from "@/components/app/Page";
import { ActivityFeed } from "@/components/home/FriendsFeed";
import {
  FEED_PAGE_SIZE,
  HomeFriendsFeedQuery,
} from "@/components/home/queries";
import { apiServerQuery } from "@/lib/api/urql-server";
import { getViewerId } from "@/utilities/auth-server";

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
export default async function ActivityPage() {
  const [viewerId, data] = await Promise.all([
    getViewerId(),
    apiServerQuery(HomeFriendsFeedQuery, {
      first: FEED_PAGE_SIZE,
      after: null,
      authors: "ALL",
    }),
  ]);
  const feed = data.me?.friendsFeed;

  return (
    <Page>
      <AppBar title="Activity" parent="/" />
      {feed === undefined ? (
        <p className="t-body text-ink-2">
          Your session has expired for this part of the app. Sign in again to
          see your activity.
        </p>
      ) : (
        <ActivityFeed
          initialNodes={feed.edges.map((edge) => edge.node)}
          initialCursor={feed.pageInfo.endCursor ?? null}
          initialHasMore={feed.pageInfo.hasNextPage}
          viewerId={viewerId}
        />
      )}
    </Page>
  );
}
