import { LoadingShell, ShellBlocks } from "@/components/app/LoadingShell";
import { Skeleton } from "@/components/ui/skeleton";
import { LIST_GRID_CLASS } from "./list/list-grid";

/**
 * `/cellars/[id]/items` while it loads (Cellar-flow `loading`): the shelf's
 * own geometry, so nothing moves when it lands. The header (name over its
 * count), the toolbar (search, sort, view), the count strip (the Open chip
 * and the kinds), then photo-filled tiles at 173 by 300. The cellar's name
 * is the server's to say, so the title is a block, not text.
 */
export function CellarHomeShell() {
  return (
    <LoadingShell label="cellar" className="flex flex-col gap-4">
      <ShellBlocks className="flex flex-col gap-3">
        <div
          data-slot="cellar-shell-head"
          className="flex min-h-11 flex-col justify-center gap-1.5 pl-9"
        >
          <Skeleton className="h-7 w-1/2" />
          <Skeleton className="h-4 w-32" />
        </div>
        <div data-slot="cellar-shell-toolbar" className="flex gap-2">
          <Skeleton className="h-11 flex-1 rounded-md" />
          <Skeleton className="h-11 w-20 rounded-md" />
          <Skeleton className="h-11 w-[92px] rounded-md" />
        </div>
        <div data-slot="cellar-shell-strip" className="flex gap-2">
          <Skeleton className="h-[46px] w-15 rounded-md" />
          <Skeleton className="h-[46px] flex-1 rounded-md" />
        </div>
        <div className={LIST_GRID_CLASS}>
          {[1, 2, 3, 4].map((i) => (
            <Skeleton key={i} className="aspect-[173/300] w-full rounded-md" />
          ))}
        </div>
      </ShellBlocks>
    </LoadingShell>
  );
}
