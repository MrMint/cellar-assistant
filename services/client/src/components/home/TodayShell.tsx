import { WhereBlockFallback } from "@/app/(authenticated)/(home)/WhereBlockFallback";
import { LoadingShell, ShellBlocks } from "@/components/app/LoadingShell";
import { Page } from "@/components/app/Page";
import { Skeleton } from "@/components/ui/skeleton";
import { DrinkTonightPending } from "./DrinkTonight";
import { ActivityLoading } from "./FriendsFeed";
import {
  HomeColumns,
  HomeRowsFallback,
  HomeSlot,
  SectionHead,
  ShortcutChips,
} from "./HomeLayout";
import { NearHold } from "./NearbySection";
import { TodayHeader } from "./TodayHeader";

/**
 * Home while it loads (Landing `loading`, STATES-12; Home-desktop
 * `home-loading`), in the page's own frame: the greeting (the time of day,
 * no name yet), the search field drawn as itself but not yet a link
 * (m06-loading-shells waits on the link), the shortcut doors; "You're at"
 * over a bar; skeletons only where data goes — the count, the where name,
 * Drink tonight,
 * To finish, the Open rail, Activity. From `lg` the board's two columns:
 * the doors as three bars, then Activity's rows at the left; You're at,
 * Open's three tiles and Near's rows at the right.
 */
export function TodayShell() {
  return (
    <LoadingShell label="home">
      <Page wide className="pb-6 md:px-4 lg:max-w-none">
        <TodayHeader
          still
          collectionLine={
            <ShellBlocks>
              <Skeleton className="h-9 w-28 rounded-md" />
            </ShellBlocks>
          }
          desktopLine={
            <ShellBlocks>
              <Skeleton className="inline-block h-9 w-28 rounded-md align-middle" />
            </ShellBlocks>
          }
        />
        <HomeColumns
          left={
            <>
              <HomeSlot at="chips">
                <div className="lg:hidden">
                  <ShortcutChips />
                </div>
                <ShellBlocks className="hidden gap-2 lg:flex">
                  {[0, 1, 2].map((key) => (
                    <Skeleton key={key} className="h-11 w-30 rounded-md" />
                  ))}
                </ShellBlocks>
              </HomeSlot>
              <HomeSlot at="toFinish" className="lg:hidden">
                <ShellBlocks>
                  <div className="flex min-h-16 items-center gap-3 rounded-md bg-card px-3">
                    <Skeleton className="size-10 shrink-0 rounded-sm" />
                    <div className="flex flex-1 flex-col gap-2">
                      <Skeleton className="h-4 w-40" />
                      <Skeleton className="h-3 w-28" />
                    </div>
                  </div>
                </ShellBlocks>
              </HomeSlot>
              <HomeSlot at="activity">
                <ActivityLoading quiet />
              </HomeSlot>
            </>
          }
          right={
            <>
              <HomeSlot at="where">
                <WhereBlockFallback />
              </HomeSlot>
              <HomeSlot at="tonight">
                <DrinkTonightPending />
              </HomeSlot>
              <HomeSlot at="nearAtPlace">
                <NearHold />
              </HomeSlot>
              <HomeSlot at="open">
                <HomeRowsFallback tiles />
              </HomeSlot>
              <HomeSlot at="nearAfterOpen" className="hidden lg:flex">
                <section aria-hidden className="flex flex-col gap-2">
                  <SectionHead id="nearby-loading-heading" title="Near" />
                  <ShellBlocks className="flex flex-col gap-4 rounded-md bg-card p-3">
                    {[0, 1, 2].map((key) => (
                      <div key={key} className="flex items-center gap-3">
                        <Skeleton className="size-10 shrink-0 rounded-sm" />
                        <div className="flex flex-1 flex-col gap-2">
                          <Skeleton className="h-3.5 w-44" />
                          <Skeleton className="h-3 w-3/5" />
                        </div>
                      </div>
                    ))}
                  </ShellBlocks>
                </section>
              </HomeSlot>
            </>
          }
        />
      </Page>
    </LoadingShell>
  );
}
