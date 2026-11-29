import type { ReactNode } from "react";
import { Back, More } from "@/components/app/icons";
import { LoadingShell, ShellBlocks } from "@/components/app/LoadingShell";
import { Page } from "@/components/app/Page";
import { ShellRows } from "@/components/app/RouteShells";
import { Skeleton } from "@/components/ui/skeleton";

/** An inert copy of a 44 pt glass disc (`GlassDisc`), for the shell's bar. */
function ShellDisc({ children }: { children: ReactNode }) {
  return (
    <span className="flex size-11 items-center justify-center rounded-disc bg-glass text-on-glass backdrop-blur-md">
      {children}
    </span>
  );
}

/**
 * The item page while it loads (X24), for all six types and the bottle
 * route (`/cellars/<c>/<type>s/<bottle>`), which render the same
 * `ItemPageView`. On a phone the bar is the hero's two glass discs, Back and
 * ⋯, over a 300 pt full-bleed photo; from `md` the bar is plain and the
 * photo a 256 pt square beside the name. Then the name and producer, the
 * taste header's three cells, your stars, "Your bottles" and the sections
 * under them. The name is the server's to say, so it is a block.
 */
export function ItemPageShell() {
  return (
    <LoadingShell label="the drink">
      <Page className="gap-6">
        {/* The bar: glass discs over the photo on a phone, plain from md. */}
        <div className="absolute inset-x-0 top-0 z-10 flex min-h-11 items-center justify-between px-3 pt-[calc(env(safe-area-inset-top)+12px)] md:hidden">
          <ShellDisc>
            <Back aria-hidden className="size-5" />
          </ShellDisc>
          <ShellDisc>
            <More aria-hidden className="size-5" />
          </ShellDisc>
        </div>
        <div className="hidden min-h-11 items-center justify-between md:flex">
          <span className="-ml-3 flex size-11 items-center justify-center text-ink-2">
            <Back aria-hidden className="size-5" />
          </span>
          <span className="flex size-11 items-center justify-center text-ink-3">
            <More aria-hidden className="size-5" />
          </span>
        </div>
        <ShellBlocks className="flex flex-col gap-6">
          <div className="flex flex-col gap-4 md:flex-row md:items-end md:gap-6">
            <Skeleton className="-mx-4 -mt-4 h-[300px] rounded-none md:mx-0 md:mt-0 md:aspect-square md:h-auto md:w-64 md:shrink-0 md:rounded-lg" />
            <div className="flex min-w-0 flex-1 flex-col gap-2">
              <div className="flex items-start gap-2">
                <Skeleton className="h-8 flex-1" />
                <Skeleton className="size-11 shrink-0 rounded-full" />
              </div>
              <Skeleton className="h-5 w-1/2" />
            </div>
          </div>
          <div className="grid grid-cols-3 gap-3">
            {[1, 2, 3].map((i) => (
              <Skeleton key={i} className="h-16 rounded-md" />
            ))}
          </div>
          <Skeleton className="h-11 w-full rounded-md" />
          <div className="flex flex-col gap-3">
            <Skeleton className="h-6 w-32" />
            <ShellRows count={2} />
          </div>
          <div className="flex flex-col gap-3">
            <Skeleton className="h-6 w-24" />
            <Skeleton className="h-32 w-full rounded-md" />
          </div>
        </ShellBlocks>
      </Page>
    </LoadingShell>
  );
}
