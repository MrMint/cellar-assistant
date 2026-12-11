import type { ReactNode } from "react";
import { EmptyState } from "@/components/app/EmptyState";
import {
  Add,
  ICON_STROKE,
  Leaderboard,
  Love,
  WantToTry,
} from "@/components/app/icons";
import { Link } from "@/components/app/Link";
import { ShellBlocks } from "@/components/app/LoadingShell";
import { OpenBottleGlyph } from "@/components/app/parts/glyphs";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { cn } from "@/lib/utils";
import { PressLink } from "./PressLink";

/**
 * Where each Home section sits on a phone: the Landing board's one column,
 * top to bottom (HOM-3..5, F-182). From `lg` the sections sit in their
 * Home-desktop column in source order instead, so a keyboard meets the main
 * column, then the right one (Home-desktop § Accessibility).
 */
export const HOME_ORDER = {
  where: "order-1",
  chips: "order-2",
  toFinish: "order-3",
  nearAtPlace: "order-4",
  open: "order-5",
  nearAfterOpen: "order-6",
  activity: "order-7",
  start: "order-8",
} as const;

/**
 * One section's box in {@link HomeColumns}, in its phone place. A section
 * that renders nothing takes no gap.
 */
export function HomeSlot({
  at,
  className,
  children,
}: {
  at: keyof typeof HOME_ORDER;
  className?: string;
  children: ReactNode;
}) {
  return (
    <div
      data-slot={`home-slot-${at}`}
      className={cn(
        "flex min-w-0 flex-col empty:hidden lg:order-none",
        HOME_ORDER[at],
        className,
      )}
    >
      {children}
    </div>
  );
}

/**
 * Home's two columns (Home-desktop `home`, DSA-6): from `lg` the person's
 * chips, To finish and Activity at the left (720 of 1288), and You're at,
 * Open and Near at the right (520), 48 apart. Friends are no longer a
 * column of their own: their rows are Activity's. Below `lg` the columns
 * melt into one, each {@link HomeSlot} in its phone place.
 */
export function HomeColumns({
  left,
  right,
}: {
  left: ReactNode;
  right: ReactNode;
}) {
  return (
    <div
      data-slot="home-columns"
      className="flex flex-col gap-6 lg:grid lg:grid-cols-[minmax(0,720fr)_minmax(0,520fr)] lg:items-start lg:gap-12"
    >
      <div
        data-slot="home-main"
        className="contents lg:flex lg:min-w-0 lg:flex-col lg:gap-6"
      >
        {left}
      </div>
      {/* Home-desktop `home-bar` (F-57, FR-5): at a bar the right column is
          You're at and Near <bar>, no Open. A phone keeps Open (F-182). */}
      <div
        data-slot="home-side"
        className="contents lg:flex lg:min-w-0 lg:flex-col lg:gap-8 lg:[&:has([data-near-slot=at-place])>[data-slot=home-slot-open]]:hidden"
      >
        {right}
      </div>
    </div>
  );
}

/**
 * A Home section's head: its name in t-head, its count in ink-3, and one
 * trailing action ("See all", "Map") as a 44-tall quiet text button.
 */
export function SectionHead({
  id,
  title,
  count,
  action,
}: {
  id: string;
  title: string;
  /** Tabular, beside the name; omitted for none. */
  count?: number | string | null;
  action?: ReactNode;
}) {
  return (
    <div className="flex min-h-11 items-center justify-between gap-2">
      {/* The count sits beside the heading, not in it: the heading's name is
          the section's name alone ("Open", as the board's outline has it). */}
      <div className="flex items-baseline gap-2">
        <h2 id={id} className="t-head m-0 text-ink">
          {title}
        </h2>
        {count !== undefined && count !== null && (
          <span className="t-cap tabular text-ink-3">{count}</span>
        )}
      </div>
      {action}
    </div>
  );
}

/**
 * The "See all" on a section head: act-ink text, 44 tall, in a 3:1 edge-2
 * outline (FR-1, F-183: every worded control keeps a boundary, as #914 did
 * for Cellars' See all). Its box ends at the 16 px gutter (F-130: a `-mr-2`
 * pulled it 8 px past).
 */
export const SEE_ALL_CLASS =
  "t-head flex min-h-11 min-w-11 shrink-0 items-center justify-center rounded-md border border-edge-2 px-2.5 text-act-ink outline-none focus-visible:outline-2 focus-visible:outline-solid focus-visible:outline-act-ink active:opacity-60 [@media(hover:hover)]:hover:opacity-70";

/**
 * The new-person Home (Landing first-run, HOM-16, STATES-7): the bottle in
 * a disc, one line, and the one way on, Add an item. No You're-at block and
 * no shortcuts over it: a new person has one call to action. The count line
 * above reads "No items yet".
 */
export function NewPersonHero() {
  return (
    <section
      aria-label="Start with one item"
      data-slot="new-person"
      className="flex justify-center pt-4"
    >
      <EmptyState
        illustration={
          <span className="flex size-24 items-center justify-center rounded-full bg-raised">
            <OpenBottleGlyph
              aria-hidden
              strokeWidth={ICON_STROKE}
              className="size-10 text-ink-2"
            />
          </span>
        }
        title="Start with one item"
        description={
          <>
            {/* Home-desktop `home-empty` (DSA-17): from `lg` a photo can
                also be dropped on the page (`home-drop`). */}
            <span className="lg:hidden">Snap its label and it lands here.</span>
            <span className="hidden lg:inline">
              Snap its label, or drop a photo here.
            </span>
          </>
        }
        action={
          <Button asChild>
            <Link href="/add?mode=bottle" underline="none">
              <Add aria-hidden strokeWidth={ICON_STROKE} />
              Add an item
            </Link>
          </Button>
        }
      />
    </section>
  );
}

/** The three list doors under the where-block (HOM-4, PAR-1), in this order. */
export const SHORTCUTS = [
  { label: "Favorites", href: "/favorites", icon: Love },
  { label: "Want to try", href: "/want-to-try", icon: WantToTry },
  { label: "Top rated", href: "/rankings", icon: Leaderboard },
] as const;

/**
 * Favorites, Want to try, Top rated (HOM-4): outlined link chips, 44 tall
 * with an `edge-2` outline (3:1), on one row that scrolls to the screen's
 * edge rather than wrapping (A35).
 */
export function ShortcutChips() {
  return (
    <nav aria-label="Shortcuts" className="-mx-4 md:mx-0">
      <ul
        data-slot="home-shortcuts"
        className="m-0 flex list-none gap-2 overflow-x-auto px-4 py-0.5 [scrollbar-width:none] md:px-0"
      >
        {SHORTCUTS.map(({ label, href, icon: Icon }) => (
          <li key={href} className="shrink-0">
            <PressLink
              href={href}
              className="t-body flex h-11 items-center gap-2 rounded-md border border-edge-2 px-3 text-ink outline-none transition-colors duration-(--ca-dur-micro) ease-standard focus-visible:outline-2 focus-visible:outline-solid focus-visible:outline-act-ink active:bg-sel [@media(hover:hover)]:hover:bg-raised"
            >
              <Icon
                aria-hidden
                strokeWidth={ICON_STROKE}
                className="size-4 shrink-0"
              />
              {label}
            </PressLink>
          </li>
        ))}
      </ul>
    </nav>
  );
}

/** A section's placeholder while it streams: a head, then rows or tiles. */
export function HomeRowsFallback({ tiles = false }: { tiles?: boolean }) {
  return (
    <ShellBlocks className="flex flex-col gap-2">
      <Skeleton className="h-5 w-28" />
      {tiles ? (
        <div className="flex gap-3 overflow-hidden">
          {[0, 1, 2].map((key) => (
            <Skeleton
              key={key}
              className={cn("aspect-[3/4] w-40 shrink-0 rounded-md md:w-48")}
            />
          ))}
        </div>
      ) : (
        <Skeleton className="h-40 w-full rounded-md" />
      )}
    </ShellBlocks>
  );
}
