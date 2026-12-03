import type { Metadata } from "next";
import { type ReactNode, Suspense } from "react";
import { Page } from "@/components/app/Page";
import { HomeColumns, HomeRowsFallback } from "@/components/home/HomeLayout";
import {
  CollectionLine,
  ContinueSectionServer,
  FriendsRankedSection,
  FriendsSection,
  InboxSection,
  NearbySectionServer,
  NewPersonGate,
  preloadHome,
} from "@/components/home/sections";
import { TodayHeader } from "@/components/home/TodayHeader";
import { getServerUser, getViewerId } from "@/utilities/auth-server";

export const metadata: Metadata = { title: "Home" };

/**
 * `/` — Home (the Landing and Shell-Home boards; L22: there is no signed-out
 * landing). Every landing comes here: sign-in, sign-up and the installed
 * app's `start_url`.
 *
 * Top to bottom on a phone, and the left column from `md`:
 *
 * 1. **The greeting, the count and the search field** (Scan, Photo).
 * 2. **The AI tray** (no header: failures first) and **Waiting on you**
 *    (matches, Needs details, n to check, friend requests, finished reads).
 * 3. **Open**: the open bottles as tiles, the furthest past its best first,
 *    and "Rate the n"; then **Drink soon**: sealed bottles whose window is
 *    ending, each with Open (Shell-Home ruling 1).
 * 4. **Nearby**, place-aware: "You're at …" within 25 m (DECISIONS 23).
 *
 * The right column from `md`, after the rest on a phone: **Friends ranked**
 * and the **Friends** feed.
 *
 * A new person (no bottles yet) gets the hero empty state instead, and no
 * count that isn't theirs (CROSS-LOT 3). Each section streams in, and fails,
 * on its own (`components/home/sections`); all their reads start at once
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
  return (
    <Page wide className="pb-6">
      <Suspense fallback={<TodayHeader />}>
        <Greeting collectionLine={collectionLine} />
      </Suspense>
      <Suspense fallback={<HomeRowsFallback />}>
        <NewPersonGate
          inbox={<InboxSection />}
          full={
            <HomeColumns
              main={
                <>
                  <Suspense fallback={null}>
                    <InboxSection />
                  </Suspense>
                  <Suspense fallback={<HomeRowsFallback tiles />}>
                    <ContinueSectionServer />
                  </Suspense>
                  <Suspense fallback={null}>
                    <NearbySectionServer />
                  </Suspense>
                </>
              }
              side={
                <>
                  <Suspense fallback={null}>
                    <FriendsRankedSection />
                  </Suspense>
                  <Suspense fallback={<HomeRowsFallback />}>
                    <FriendsSection viewerId={viewerId} />
                  </Suspense>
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
async function Greeting({ collectionLine }: { collectionLine: ReactNode }) {
  const user = await getServerUser();
  return (
    <TodayHeader
      displayName={user.displayName}
      collectionLine={collectionLine}
    />
  );
}
