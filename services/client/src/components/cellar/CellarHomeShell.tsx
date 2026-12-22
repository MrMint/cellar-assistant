import { LoadingShell, ShellBlocks } from "@/components/app/LoadingShell";
import { DesktopHeaderContent } from "@/components/shell/DesktopHeader";
import { Skeleton } from "@/components/ui/skeleton";
import { LIST_GRID_CLASS } from "./list/list-grid";

const LOADING_SEARCH = {
  scope: "cellars",
  placeholder: "Search this cellar",
} as const;

/**
 * `/cellars/[id]/items` while it loads (Cellar-flow `loading`): the shelf's
 * own geometry, so nothing moves when it lands. The header (name over its
 * count), the toolbar (search, sort, view), the count strip (the Open chip
 * and the kinds), then photo-filled tiles at 173 by 300. The cellar's name
 * is the server's to say, so the title is a block, not text.
 */
export function CellarHomeShell() {
  return (
    <LoadingShell label="cellar" className="flex flex-col gap-4 md:px-4">
      {/* F-261 (walk-b N4): while it loads, the desk header's field is
          already the shelf's (the Cellars scope, as CellarList sets it once
          the cellar's name is known), never the unscoped default. */}
      <DesktopHeaderContent
        title={
          <span
            aria-hidden
            className="inline-block h-7 w-48 animate-pulse rounded-xs bg-skel align-middle motion-reduce:animate-none"
          />
        }
        search={LOADING_SEARCH}
      />
      <ShellBlocks className="flex flex-col gap-3">
        <div
          data-slot="cellar-shell-head"
          className="flex min-h-11 flex-col justify-center gap-1.5 pl-9 md:hidden"
        >
          <Skeleton className="h-7 w-1/2" />
          <Skeleton className="h-4 w-32" />
        </div>
        {/* Cellars-desktop `shelf-loading`: one bar, the strip then
            Select, Arrange and view, over rows of tiles. */}
        <div className="flex flex-col gap-3 md:flex-row-reverse md:items-center md:gap-2">
          <div data-slot="cellar-shell-toolbar" className="flex gap-2">
            {/* F-261: a desk's one search is the header's; the toolbar
                draws none there, so neither does its skeleton. */}
            <Skeleton className="h-11 flex-1 rounded-md md:hidden" />
            <Skeleton className="hidden h-11 w-20 rounded-md md:block" />
            <Skeleton className="h-11 w-20 rounded-md" />
            <Skeleton className="h-11 w-[92px] rounded-md" />
          </div>
          <div data-slot="cellar-shell-strip" className="flex gap-2 md:flex-1">
            <Skeleton className="h-[46px] w-15 rounded-md" />
            <Skeleton className="h-[46px] flex-1 rounded-md md:max-w-xl" />
          </div>
        </div>
        <div className={LIST_GRID_CLASS}>
          {[1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12].map((i) => (
            <Skeleton
              key={i}
              className={
                i > 4
                  ? "hidden aspect-[173/300] w-full rounded-md md:block"
                  : "aspect-[173/300] w-full rounded-md"
              }
            />
          ))}
        </div>
      </ShellBlocks>
    </LoadingShell>
  );
}
