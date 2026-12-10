import type { Metadata } from "next";
import { type ReactNode, Suspense } from "react";
import { OfflineStrip } from "@/components/app/overlays/OfflineStrip";
import { Page } from "@/components/app/Page";
import { ActivityLoading } from "@/components/home/FriendsFeed";
import {
  HomeColumns,
  HomeRowsFallback,
  ShortcutChips,
} from "@/components/home/HomeLayout";
import {
  CollectionLine,
  ContinueSectionServer,
  FriendsSection,
  NearbySectionServer,
  NewPersonGate,
  preloadHome,
  ToFinishSection,
  WhereSection,
} from "@/components/home/sections";
import { TodayHeader } from "@/components/home/TodayHeader";
import { getServerUser, getViewerId } from "@/utilities/auth-server";
import { HomeCompactBar } from "./HomeCompactBar";
import { WhereBlockFallback } from "./WhereBlockFallback";

export const metadata: Metadata = { title: "Home" };

/** The id on Home's header, which the compact bar watches (FI1-11). */
const HOME_HEAD_ID = "home-head";

/**
 * `/` — Home (the Landing board, which owns every Home frame; L22: there is
 * no signed-out landing). Every landing comes here: sign-in, sign-up and the
 * installed app's `start_url`.
 *
 * Top to bottom on a phone (Landing round 8 and (c)):
 *
 * 1. **The greeting**, the item count under it and the Me avatar; the
 *    **search field** with Scan and Photo.
 * 2. **You're at** — the cellar, the place, or "Where are you?" — which
 *    opens the where sheet (HOM-3).
 * 3. **Favorites, Want to try, Top rated** (HOM-4).
 * 4. **To finish**, only when something waits (HOM-5).
 * 5. **Open**, the rail past its best first; **Near**; then **Activity**.
 *    At a place, Near moves up above Open, right under To finish (F-182).
 *
 * From `md` Activity takes the right column. A new person (no items yet)
 * gets "No items yet" and the one call to action, Add an item, instead of
 * 2–5 (Landing first-run). Each section streams in, and fails, on its own
 * (`components/home/sections`); all their reads start at once
 * (`preloadHome`), so the gate's stats read is not a hop in front of them.
 */
export default async function Today() {
  // Every section's read starts now, together, rather than once the session
  // and then the new-person stats read have answered.
  preloadHome();
  // The signed-in gate and the id, from the API token the proxy already put
  // in the cookie: no `/get-session` in front of the page (perf-1202 P5).
  const viewerId = await getViewerId();
  const collectionLine = (
    <Suspense fallback={null}>
      <CollectionLine />
    </Suspense>
  );
  const toFinish = (
    <Suspense fallback={null}>
      <ToFinishSection />
    </Suspense>
  );
  return (
    <Page wide className="pb-6">
      <HomeCompactBar headId={HOME_HEAD_ID} />
      {/* A box of its own, not `contents`: the bar observes it. */}
      <div id={HOME_HEAD_ID}>
        <Suspense fallback={<TodayHeader />}>
          <Greeting collectionLine={collectionLine} />
        </Suspense>
      </div>
      {/* FI1-8 / H5-96: offline-top draws the strip under the search field. */}
      <OfflineStrip placed />
      <Suspense fallback={<HomeRowsFallback />}>
        <NewPersonGate
          toFinish={toFinish}
          full={
            <>
              <Suspense fallback={<WhereBlockFallback />}>
                <WhereSection />
              </Suspense>
              <ShortcutChips />
              {toFinish}
              <HomeColumns
                main={
                  <>
                    {/* Landing `bar` (F-182): at a place, Near comes
                        right under To finish; else after Open. */}
                    <Suspense fallback={null}>
                      <NearbySectionServer slot="at-place" />
                    </Suspense>
                    <Suspense fallback={<HomeRowsFallback tiles />}>
                      <ContinueSectionServer />
                    </Suspense>
                    <Suspense fallback={null}>
                      <NearbySectionServer slot="after-open" />
                    </Suspense>
                  </>
                }
                side={
                  <Suspense fallback={<ActivityLoading />}>
                    <FriendsSection viewerId={viewerId} />
                  </Suspense>
                }
              />
            </>
          }
        />
      </Suspense>
    </Page>
  );
}

/**
 * The header with the viewer's name. The token carries no name, so this is
 * the one part of Home that waits for the session read — the same one the
 * layout's `ViewerGate` makes (`cache()` shares it) — and it streams in on
 * its own instead of holding the page.
 */
async function Greeting({ collectionLine }: { collectionLine: ReactNode }) {
  const user = await getServerUser();
  return (
    <TodayHeader
      displayName={user.displayName}
      collectionLine={collectionLine}
    />
  );
}
