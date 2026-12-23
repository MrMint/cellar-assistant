import { LayoutGrid } from "lucide-react";
import { Arrange, ICON_STROKE, ListView, Search } from "@/components/app/icons";
import { LoadingShell, ShellBlocks } from "@/components/app/LoadingShell";
import { DesktopHeaderContent } from "@/components/shell/DesktopHeader";
import { Skeleton } from "@/components/ui/skeleton";
import { cn } from "@/lib/utils";
import { ListTitle } from "./list/ListHeader";
import { LIST_GRID_CLASS } from "./list/list-grid";

const LOADING_SEARCH = {
  scope: "cellars",
  placeholder: "Search this cellar",
} as const;
const LOADING_SEARCH_ALL = {
  scope: "cellars",
  placeholder: "Search all bottles",
} as const;

const TOOL =
  "flex h-11 items-center rounded-md border border-edge-2 text-ink t-head";

/**
 * All bottles' own title is known before its bottles are, so its tools are
 * drawn as they will be, and only Open and the kinds wait (All-bottles
 * `loading`). Still, as every placeholder is, so not read or tapped.
 */
function AllTools() {
  return (
    <>
      <span
        className={cn(TOOL, "flex-1 gap-2 bg-card px-3 text-ink-3 md:hidden")}
      >
        <Search strokeWidth={ICON_STROKE} className="size-5" />
        <span className="t-body">Search</span>
      </span>
      <span className={cn(TOOL, "gap-2 px-3")}>
        <Arrange strokeWidth={ICON_STROKE} className="size-5" />
        A–Z
      </span>
      <span className={cn(TOOL, "h-[46px] w-[92px] bg-card text-ink-2")}>
        <span className="flex h-full flex-1 items-center justify-center rounded-md bg-sel text-ink ring-1 ring-ink ring-inset">
          <LayoutGrid strokeWidth={ICON_STROKE} className="size-5" />
        </span>
        <span className="flex flex-1 items-center justify-center">
          <ListView strokeWidth={ICON_STROKE} className="size-5" />
        </span>
      </span>
    </>
  );
}

/**
 * `/cellars/[id]/items` while it loads (Cellar-flow `loading`): the shelf's
 * own geometry, so nothing moves when it lands. The header (name over its
 * count), the toolbar (search, sort, view), the count strip (the Open chip
 * and the kinds), then photo-filled tiles at 173 by 300. The cellar's name
 * is the server's to say, so the title is a block, not text; All bottles
 * (`all`) says its own.
 */
export function CellarHomeShell({ all = false }: { all?: boolean }) {
  return (
    <LoadingShell
      label={all ? "all bottles" : "cellar"}
      className="flex flex-col gap-4 md:px-4"
    >
      {/* F-261 (walk-b N4): while it loads, the desk header's field is
          already the shelf's (the Cellars scope, as CellarList sets it once
          the cellar's name is known), never the unscoped default. */}
      <DesktopHeaderContent
        title={
          all ? (
            "All bottles"
          ) : (
            <span
              aria-hidden
              className="inline-block h-7 w-48 animate-pulse rounded-xs bg-skel align-middle motion-reduce:animate-none"
            />
          )
        }
        search={all ? LOADING_SEARCH_ALL : LOADING_SEARCH}
      />
      {all && (
        <div className="-mt-1 -mb-1 md:hidden">
          <ListTitle
            back
            title="All bottles"
            // The count's line, held so the tools under it don't move.
            meta={<span aria-hidden className="h-4" />}
          />
        </div>
      )}
      <ShellBlocks className="flex flex-col gap-3">
        {!all && (
          <div
            data-slot="cellar-shell-head"
            className="flex min-h-11 flex-col justify-center gap-1.5 pl-9 md:hidden"
          >
            <Skeleton className="h-7 w-1/2" />
            <Skeleton className="h-4 w-32" />
          </div>
        )}
        {/* Cellars-desktop `shelf-loading`: one bar, the strip then
            Select, Arrange and view, over rows of tiles. */}
        <div className="flex flex-col gap-3 md:flex-row-reverse md:items-center md:gap-2">
          <div data-slot="cellar-shell-toolbar" className="flex gap-2">
            {/* F-261: a desk's one search is the header's; the toolbar
                draws none there, so neither does its skeleton. */}
            {all ? (
              <AllTools />
            ) : (
              <>
                <Skeleton className="h-11 flex-1 rounded-md md:hidden" />
                <Skeleton className="hidden h-11 w-20 rounded-md md:block" />
                <Skeleton className="h-11 w-20 rounded-md" />
                <Skeleton className="h-11 w-[92px] rounded-md" />
              </>
            )}
          </div>
          <div data-slot="cellar-shell-strip" className="flex gap-3 md:flex-1">
            {all ? (
              <>
                <span className={cn(TOOL, "h-[46px] w-26")} />
                <span className={cn(TOOL, "h-[46px] flex-1 md:max-w-xl")} />
              </>
            ) : (
              <>
                <Skeleton className="h-[46px] w-26 rounded-md" />
                <Skeleton className="h-[46px] flex-1 rounded-md md:max-w-xl" />
              </>
            )}
          </div>
        </div>
        <div className={cn(LIST_GRID_CLASS, all && "max-md:mt-2")}>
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
