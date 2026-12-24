/**
 * The Lists index loading, from `md` (Lists-desktop `index-loading`,
 * DSB-48): the pins in the 280 column with a skeleton for each count, and
 * two sections of skeleton cards (five, then three) in the card grid. The
 * phone keeps `TierListsShell`.
 */

import { DesktopHeaderContent } from "@/components/shell/DesktopHeader";
import { Skeleton } from "@/components/ui/skeleton";
import { cn } from "@/lib/utils";
import { ListPins } from "./ListPins";

const SKELETON_SECTIONS = [
  ["w-[70%]", "w-[56%]", "w-[64%]", "w-[48%]", "w-[60%]"],
  ["w-[52%]", "w-[66%]", "w-[58%]"],
] as const;

function SkeletonCard({ width }: { width: string }) {
  return (
    <li
      data-slot="list-card-skeleton"
      className="flex min-h-[164px] flex-col gap-2.5 rounded-lg bg-card p-4"
    >
      <Skeleton className={cn("h-[18px]", width)} />
      <Skeleton className="h-2.5 w-2/5" />
      <Skeleton className="h-2.5 w-4/5" />
      <Skeleton className="mt-auto h-1.5 w-full" />
    </li>
  );
}

export function ListsIndexLoading() {
  return (
    <>
      <DesktopHeaderContent
        title="Lists"
        search={{ scope: "lists", placeholder: "Search lists" }}
      />
      <div
        data-slot="lists-index-loading"
        className="hidden md:flex md:items-start md:gap-8 md:px-4"
      >
        <aside aria-label="Pinned" className="flex w-[280px] flex-none">
          <div className="w-full">
            <ListPins counts={null} loading />
          </div>
        </aside>
        <div
          role="status"
          aria-label="Loading your lists"
          className="flex min-w-0 flex-1 flex-col gap-8"
        >
          {SKELETON_SECTIONS.map((widths) => (
            <section key={widths.length} className="flex flex-col gap-3">
              <Skeleton className="h-5 w-24" />
              <ul className="m-0 grid list-none grid-cols-[repeat(auto-fill,minmax(300px,1fr))] gap-4 p-0">
                {widths.map((width, index) => (
                  <SkeletonCard
                    // biome-ignore lint/suspicious/noArrayIndexKey: fixed skeleton cells.
                    key={index}
                    width={width}
                  />
                ))}
              </ul>
            </section>
          ))}
        </div>
      </div>
    </>
  );
}
