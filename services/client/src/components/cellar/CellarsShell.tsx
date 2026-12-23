import { Add, ICON_STROKE, Search } from "@/components/app/icons";
import { Link } from "@/components/app/Link";
import { LoadingShell, ShellBlocks } from "@/components/app/LoadingShell";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { cn } from "@/lib/utils";
import { CellarSegments, CellarsDesktopHeader } from "./CellarSegments";

/**
 * Cellar cards: a phone's first screen shows two under Drink soon; from `md`
 * the board's eight (`index-loading`), two rows of four.
 */
const CARDS = [1, 2, 3, 4, 5, 6, 7, 8];
const PHONE_CARDS = 2;
/** Drink soon's rows, as the loaded panel draws at most. */
const SOON_ROWS = ["w-[64%]", "w-[52%]", "w-[70%]"];

/**
 * `/cellars` while it loads (Cellars-Shelves `index-loading`): the page's
 * head as `Cellars` draws it, "Cellars" at the tab root's large weight and
 * New cellar (the real link, so it works before the list arrives: the route
 * opens the same sheet), the Cellars · Recipes segment (real links), then a
 * Drink soon band of three rows (A29) above the card skeletons, each a
 * 184 px strip of four cells and the card's three lines, no outline.
 *
 * From `md` (Cellars-desktop `index-loading`): the title, segment and New
 * cellar are the desktop header's, Drink soon is one panel of three cells,
 * and eight cards sit four to a row with 132 strips.
 */
function NewCellarLink() {
  return (
    <Button
      asChild
      variant="outline"
      className="pr-3.5 pl-2.5 max-[359px]:size-11 max-[359px]:p-0"
    >
      <Link href="/cellars/add" underline="none">
        <Add aria-hidden strokeWidth={ICON_STROKE} />
        <span className="max-[359px]:sr-only">New cellar</span>
      </Link>
    </Button>
  );
}

/**
 * The phone's way to the search the desktop header has (CELLAR-24): a door in
 * the field's shape, as Home's, to Search on Your cellars.
 */
export function CellarsSearchDoor() {
  return (
    <Link
      href="/search?in=bottles"
      underline="none"
      data-slot="cellars-search"
      className="flex h-[46px] items-center gap-3 rounded-md border border-edge-2 bg-card px-3 text-ink-3 outline-none focus-visible:outline-2 focus-visible:outline-solid focus-visible:outline-act-ink active:bg-raised md:hidden"
    >
      <Search
        aria-hidden
        strokeWidth={ICON_STROKE}
        className="size-5 shrink-0 text-glyph"
      />
      <span className="t-body truncate">Search your cellars</span>
    </Link>
  );
}

export function CellarsShell() {
  return (
    <LoadingShell label="your cellars" className="flex flex-col gap-4 md:px-4">
      <CellarsDesktopHeader current="cellars" actions={<NewCellarLink />} />
      <div className="flex min-h-11 items-center gap-3 md:hidden">
        <p className="t-large m-0 min-w-0 flex-1 whitespace-nowrap text-ink">
          Cellars
        </p>
        <NewCellarLink />
      </div>
      <CellarSegments current="cellars" className="md:hidden" />
      <CellarsSearchDoor />
      <ShellBlocks className="flex flex-col gap-4">
        <div
          data-slot="all-bottles-skeleton"
          className="flex min-h-[72px] items-center gap-3 rounded-lg bg-card px-3 py-2"
        >
          <Skeleton className="size-[54px] shrink-0 rounded-sm" />
          <div className="flex min-w-0 flex-1 flex-col gap-2">
            <Skeleton className="h-3.5 w-24" />
            <Skeleton className="h-2.5 w-36" />
          </div>
        </div>
        <div data-slot="drink-soon-skeleton" className="flex flex-col gap-3">
          <div className="flex min-h-11 items-end pt-2">
            <Skeleton className="h-4 w-[84px]" />
          </div>
          <div className="flex flex-col overflow-hidden rounded-lg bg-card md:grid md:grid-cols-3">
            {SOON_ROWS.map((width, i) => (
              <div
                key={width}
                className="relative flex min-h-16 items-center gap-3 px-4 py-2 md:min-h-19 md:py-3"
              >
                {i > 0 && (
                  <span className="absolute top-0 right-0 left-[68px] h-px bg-edge md:top-3.5 md:right-auto md:bottom-3.5 md:left-0 md:h-auto md:w-px" />
                )}
                <Skeleton className="size-10 shrink-0 rounded-sm" />
                <div className="flex min-w-0 flex-1 flex-col gap-2">
                  <Skeleton className={`h-3.5 ${width}`} />
                  <Skeleton className="h-2.5 w-[40%]" />
                </div>
              </div>
            ))}
          </div>
        </div>
        <div className="flex min-h-11 items-end pt-2">
          <Skeleton className="h-4 w-16" />
        </div>
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4">
          {CARDS.map((i) => (
            <div
              key={i}
              className={cn(
                "flex flex-col overflow-hidden rounded-lg bg-card",
                i > PHONE_CARDS && "hidden md:flex",
              )}
            >
              <div className="grid h-[184px] grid-cols-4 gap-0.5 md:h-[132px]">
                {[1, 2, 3, 4].map((j) => (
                  <Skeleton key={j} className="h-full rounded-none" />
                ))}
              </div>
              <div className="flex flex-col gap-2.5 px-4 pt-3.5 pb-4">
                <Skeleton className="h-6 w-[46%]" />
                <Skeleton className="h-2.5 w-[62%]" />
                <Skeleton className="h-2.5 w-[70%]" />
              </div>
            </div>
          ))}
        </div>
      </ShellBlocks>
    </LoadingShell>
  );
}
