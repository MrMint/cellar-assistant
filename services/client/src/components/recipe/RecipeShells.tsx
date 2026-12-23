import { Add, ChevronLeft, More } from "@/components/app/icons";
import { LoadingShell, ShellBlocks } from "@/components/app/LoadingShell";
import { Page } from "@/components/app/Page";
import { MeAvatar } from "@/components/app/TabBar";
import {
  CellarSegments,
  CellarsDesktopHeader,
} from "@/components/cellar/CellarSegments";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";

const CARDS = [1, 2, 3, 4];

/**
 * `/recipes` while it loads (X15's "correct loading titles"): the page's own
 * title, "Recipes", and its outlined New recipe — real from the first frame —
 * then the search field, Your bar, Yours and the list's rows. It used to say "All Recipes" with a
 * spinner, for a page titled something else, and it stood in for every
 * recipe's own page too; it sits in the `(index)` group now so it wraps
 * `/recipes` alone.
 */
/** Inert until the page arrives: the sheet lives on the page. */
function InertNewRecipe() {
  return (
    <Button variant="outline" className="shrink-0" disabled>
      <Add aria-hidden />
      New recipe
    </Button>
  );
}

export function RecipesShell() {
  return (
    <LoadingShell label="recipes">
      <Page wide className="gap-4 md:mx-0 md:max-w-none md:px-4">
        <CellarsDesktopHeader current="bar" actions={<InertNewRecipe />} />
        <div className="flex min-h-11 items-center gap-3 md:hidden">
          <p className="t-large m-0 min-w-0 flex-1 text-ink">Recipes</p>
          <InertNewRecipe />
          <MeAvatar className="-mr-1.5" />
        </div>
        {/* The Cellars · Recipes pair, real from the first frame, as on the
            page and on the Cellars shell (RA-18 (3), H5-119). */}
        <CellarSegments current="bar" className="md:hidden" />
        <ShellBlocks className="flex flex-col gap-6">
          <Skeleton className="h-11 w-full rounded-full" />
          <Skeleton className="h-16 w-full rounded-lg" />
          <Skeleton className="h-36 w-full rounded-md" />
          <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
            {CARDS.map((key) => (
              <Skeleton key={key} className="h-[88px] w-full rounded-lg" />
            ))}
          </div>
        </ShellBlocks>
      </Page>
    </LoadingShell>
  );
}

/**
 * One recipe while it loads: the page's bar (Back and ⋯ where `AppBar` draws
 * them, no title yet — a guessed name would be wrong), the hero and the
 * ingredient card in their own places.
 */
export function RecipeDetailShell() {
  return (
    <LoadingShell label="the recipe">
      <div className="flex flex-col gap-4 md:px-4">
        <div className="flex min-h-11 items-center gap-1">
          {/* AppBar's Back: its chevron, at its -ml-3 (F-49). */}
          <span className="-ml-3 flex size-11 shrink-0 items-center justify-center text-ink-2">
            <ChevronLeft aria-hidden className="size-5" />
          </span>
          <ShellBlocks className="flex-1">
            <Skeleton className="h-5 w-40" />
          </ShellBlocks>
          <span className="flex size-11 items-center justify-center text-ink-3">
            <More aria-hidden className="size-5" />
          </span>
        </div>
        <ShellBlocks className="grid grid-cols-1 gap-4 sm:grid-cols-3">
          <Skeleton className="aspect-[4/3] w-full rounded-lg sm:aspect-square" />
          <div className="flex flex-col gap-4 sm:col-span-2">
            <Skeleton className="h-28 w-full rounded-lg" />
            <Skeleton className="h-48 w-full rounded-lg" />
          </div>
        </ShellBlocks>
      </div>
    </LoadingShell>
  );
}
