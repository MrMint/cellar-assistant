import type { ReactNode } from "react";
import { ChevronLeft, More } from "@/components/app/icons";
import { LoadingShell, ShellBlocks } from "@/components/app/LoadingShell";
import { Page } from "@/components/app/Page";
import { ShellRows } from "@/components/app/RouteShells";
import { Skeleton } from "@/components/ui/skeleton";

/**
 * An inert copy of the item bar's disc: a bare hero's (`ItemAppBar`'s
 * `bare`, card fill with a 3:1 ring, A9) — the shell can't know a photo is
 * coming, and the no-photo page is the common one.
 */
function ShellDisc({ children }: { children: ReactNode }) {
  return (
    <span className="flex size-11 items-center justify-center rounded-disc bg-card text-ink shadow-[inset_0_0_0_1px_var(--color-edge-2)]">
      {children}
    </span>
  );
}

/**
 * The item page while it loads (X24), for all six types and the bottle
 * route (`/cellars/<c>/<type>s/<bottle>`), which render the same
 * `ItemPageView`, in its shape (Cellars-Pour): Back and ⋯ discs, the 72×96
 * plate beside the name and meta line (CEL-67), the verdict's head and
 * stars row with the heart at its end, the bottle block, Your rank and Your
 * log. From `md` the bar is plain. The name is the server's to say, so it
 * is a block.
 */
export function ItemPageShell() {
  return (
    <LoadingShell label="the drink">
      <Page className="gap-6">
        {/* The bar: two discs on a phone, plain from md. */}
        <div className="absolute inset-x-0 top-0 z-10 flex min-h-11 items-center justify-between px-2 pt-[calc(env(safe-area-inset-top)+6px)] md:hidden">
          <ShellDisc>
            <ChevronLeft aria-hidden className="size-5" />
          </ShellDisc>
          <ShellDisc>
            <More aria-hidden className="size-5" />
          </ShellDisc>
        </div>
        <div className="hidden min-h-11 items-center justify-between md:flex">
          <span className="-ml-3 flex size-11 items-center justify-center text-ink-2">
            <ChevronLeft aria-hidden className="size-5" />
          </span>
          <span className="flex size-11 items-center justify-center text-ink-3">
            <More aria-hidden className="size-5" />
          </span>
        </div>
        <ShellBlocks className="flex flex-col gap-6 pt-12 md:pt-0">
          <div className="flex items-center gap-4">
            <Skeleton className="h-24 w-[72px] shrink-0 rounded-lg" />
            <div className="flex min-w-0 flex-1 flex-col gap-2">
              <Skeleton className="h-9 w-4/5" />
              <Skeleton className="h-4 w-1/2" />
            </div>
          </div>
          <div className="flex flex-col gap-2">
            <div className="flex items-center justify-between">
              <Skeleton className="h-3 w-[72px]" />
              <Skeleton className="h-3 w-20" />
            </div>
            <div className="flex h-11 items-center justify-between">
              <Skeleton className="h-10 w-56" />
              <Skeleton className="size-11 shrink-0 rounded-full" />
            </div>
          </div>
          <Skeleton className="h-36 w-full rounded-lg" />
          <div className="flex flex-col gap-3">
            <Skeleton className="h-6 w-28" />
            <Skeleton className="h-16 w-full rounded-lg" />
          </div>
          <div className="flex flex-col gap-3">
            <Skeleton className="h-6 w-24" />
            <ShellRows count={2} />
          </div>
        </ShellBlocks>
      </Page>
    </LoadingShell>
  );
}
