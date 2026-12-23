import type { Metadata } from "next";
import { type ReactNode, Suspense } from "react";
import { OfflineStrip } from "@/components/app/overlays/OfflineStrip";
import { Page } from "@/components/app/Page";
import { DrinkTonightPending } from "@/components/home/DrinkTonight";
import { ActivityLoading } from "@/components/home/FriendsFeed";
import {
  HomeColumns,
  HomeRowsFallback,
  HomeSlot,
  NewPersonHero,
  ShortcutChips,
} from "@/components/home/HomeLayout";
import { NearHold, NearPending } from "@/components/home/NearbySection";
import { NearLimit } from "@/components/home/NearLimit";
import {
  CollectionLine,
  ContinueSectionServer,
  FirstActivity,
  FriendsSection,
  NearbySectionServer,
  NewPersonGate,
  preloadHome,
  ToFinishSection,
  TonightSection,
  WhereSection,
} from "@/components/home/sections";
import { TodayHeader } from "@/components/home/TodayHeader";
import { getServerUser, getViewerId } from "@/utilities/auth-server";
import { HomeCompactBar } from "./HomeCompactBar";
import { HomeDrop } from "./HomeDrop";
import { WhereBlockFallback } from "./WhereBlockFallback";

export const metadata: Metadata = { title: "Home" };

/** The id on Home's header, which the compact bar watches (FI1-11). */
const HOME_HEAD_ID = "home-head";

/**
 * `/` — Home (the Landing board on a phone, which owns every phone Home
 * frame; Home-desktop from `md`; L22: there is no signed-out landing).
 * Every landing comes here: sign-in, sign-up and the installed app's
 * `start_url`.
 *
 * Top to bottom on a phone (Landing round 8 and (c)):
 *
 * 1. **The greeting**, the bottle count under it, a door to them all, and the Me avatar; the
 *    **search field** with Scan and Photo.
 * 2. **You're at** — the cellar, the place, or "Where are you?" — which
 *    opens the where sheet (HOM-3).
 *    Right under it, **Drink tonight**, when something fits.
 * 3. **Favorites, Want to try, Top rated** (HOM-4).
 * 4. **To finish**, only when something waits (HOM-5).
 * 5. **Open**, the rail past its best first; **Near**; then **Activity**.
 *    At a place, Near moves up above Open, right under To finish (F-182).
 *
 * From `md` the greeting and the count are the shell header's (L4), whose
 * search field replaces the pill, and a photo dragged over the window can
 * be dropped to add it (`home-drop`). From `lg` Home is two columns
 * (Home-desktop `home`, DSA-6): the chips, To finish and Activity at the
 * left; You're at, Open and Near at the right.
 *
 * A new person (no items yet) gets "Start with one item" and its one call
 * to action instead of 2–5 (Landing first-run), then their friends' Activity
 * once they have a friend (START-16); from `lg` the right column keeps "Where
 * are you?" and Activity's Invite a friend (`home-empty`).
 * Each section streams in, and fails, on its own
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
  const desktopLine = (
    // The header centres its two lines: the door's height is held for it.
    <Suspense fallback={<span className="inline-block h-9 align-middle" />}>
      <CollectionLine inline />
    </Suspense>
  );
  const toFinish = (
    <HomeSlot at="toFinish">
      <Suspense fallback={null}>
        <ToFinishSection />
      </Suspense>
    </HomeSlot>
  );
  const where = (
    <HomeSlot at="where">
      <Suspense fallback={<WhereBlockFallback />}>
        <WhereSection />
      </Suspense>
    </HomeSlot>
  );
  const activity = (
    <HomeSlot at="activity">
      <Suspense fallback={<ActivityLoading />}>
        <FriendsSection viewerId={viewerId} />
      </Suspense>
    </HomeSlot>
  );
  return (
    // From `md` the shell header's 32 px gutter, so the edges line up (HOME-25).
    <Page wide className="pb-6 md:px-4 lg:max-w-none">
      <HomeCompactBar headId={HOME_HEAD_ID} />
      {/* A box of its own, not `contents`: the bar observes it. */}
      <div id={HOME_HEAD_ID} className="md:hidden">
        <Suspense
          fallback={<TodayHeader collectionLine={null} desktopLine={null} />}
        >
          <Greeting collectionLine={collectionLine} desktopLine={desktopLine} />
        </Suspense>
      </div>
      <HomeDrop />
      {/* FI1-8 / H5-96: offline-top draws the strip under the search field;
          from `lg` it spans both columns (`home-offline`). */}
      <OfflineStrip placed />
      <Suspense fallback={<HomeRowsFallback />}>
        <NewPersonGate
          first={
            <HomeColumns
              left={
                <>
                  {toFinish}
                  <HomeSlot at="start">
                    <NewPersonHero />
                  </HomeSlot>
                </>
              }
              right={
                <>
                  {/* Landing first-run draws no You're at on a phone. */}
                  <div className="hidden lg:contents">{where}</div>
                  <Suspense fallback={null}>
                    <FirstActivity>{activity}</FirstActivity>
                  </Suspense>
                </>
              }
            />
          }
          full={
            <HomeColumns
              left={
                <>
                  <HomeSlot at="chips">
                    <ShortcutChips />
                  </HomeSlot>
                  {toFinish}
                  {activity}
                </>
              }
              right={
                <>
                  <NearLimit />
                  {where}
                  <HomeSlot at="tonight">
                    <Suspense fallback={<DrinkTonightPending />}>
                      <TonightSection />
                    </Suspense>
                  </HomeSlot>
                  {/* Landing `bar` (F-182): at a place, Near comes right
                      under To finish (on a phone) or You're at; else after
                      Open. */}
                  <HomeSlot at="nearAtPlace">
                    {/* VB-3: its place is held from the first paint when a
                        place is picked. */}
                    <Suspense fallback={<NearHold />}>
                      <NearbySectionServer slot="at-place" />
                    </Suspense>
                  </HomeSlot>
                  <HomeSlot at="open">
                    <Suspense fallback={<HomeRowsFallback tiles />}>
                      <ContinueSectionServer />
                    </Suspense>
                  </HomeSlot>
                  <HomeSlot at="nearAfterOpen">
                    <Suspense fallback={<NearPending />}>
                      <NearbySectionServer slot="after-open" />
                    </Suspense>
                  </HomeSlot>
                </>
              }
            />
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
async function Greeting({
  collectionLine,
  desktopLine,
}: {
  collectionLine: ReactNode;
  desktopLine: ReactNode;
}) {
  const user = await getServerUser();
  return (
    <TodayHeader
      displayName={user.displayName}
      collectionLine={collectionLine}
      desktopLine={desktopLine}
    />
  );
}
