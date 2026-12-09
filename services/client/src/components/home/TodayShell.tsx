import { WhereBlockFallback } from "@/app/(authenticated)/(home)/WhereBlockFallback";
import { LoadingShell, ShellBlocks } from "@/components/app/LoadingShell";
import { Page } from "@/components/app/Page";
import { Skeleton } from "@/components/ui/skeleton";
import { ActivityLoading } from "./FriendsFeed";
import { HomeColumns, HomeRowsFallback, ShortcutChips } from "./HomeLayout";
import { TodayHeader } from "./TodayHeader";

/**
 * Home while it loads (Landing `loading`, STATES-12), in the page's own
 * frame: the greeting (the time of day, no name yet), the search field
 * drawn as itself but not yet a link (m06-loading-shells waits on the link),
 * the shortcut doors; "You're at" over a bar; skeletons
 * only where data goes — the count, the where name, To finish, the Open
 * rail, Activity.
 */
export function TodayShell() {
  return (
    <LoadingShell label="home">
      <Page wide className="pb-6">
        <TodayHeader
          still
          collectionLine={
            <ShellBlocks>
              <Skeleton className="h-3.5 w-18" />
            </ShellBlocks>
          }
        />
        <WhereBlockFallback />
        <ShortcutChips />
        <ShellBlocks>
          <div className="flex min-h-16 items-center gap-3 rounded-md bg-card px-3">
            <Skeleton className="size-10 shrink-0 rounded-sm" />
            <div className="flex flex-1 flex-col gap-2">
              <Skeleton className="h-4 w-40" />
              <Skeleton className="h-3 w-28" />
            </div>
          </div>
        </ShellBlocks>
        <HomeColumns
          main={<HomeRowsFallback tiles />}
          side={<ActivityLoading quiet />}
        />
      </Page>
    </LoadingShell>
  );
}
