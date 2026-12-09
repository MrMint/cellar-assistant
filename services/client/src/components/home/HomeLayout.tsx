import type { ReactNode } from "react";
import { EmptyState } from "@/components/app/EmptyState";
import {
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
 * Home's two columns from `md` (Shell-Home-desktop): the person's own things
 * at the left, friends at the right. On a phone they are one column, the
 * friends after the rest.
 */
export function HomeColumns({
  main,
  side,
}: {
  main: ReactNode;
  side: ReactNode;
}) {
  return (
    <div className="grid grid-cols-1 gap-8 md:grid-cols-[minmax(0,1fr)_minmax(0,20rem)] md:gap-6 xl:grid-cols-[minmax(0,1fr)_minmax(0,27rem)] xl:gap-8">
      <div data-slot="home-main" className="flex min-w-0 flex-col gap-8">
        {main}
      </div>
      <aside
        aria-label="Friends"
        data-slot="home-side"
        className="flex min-w-0 flex-col gap-8"
      >
        {side}
      </aside>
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
      <h2 id={id} className="t-head m-0 flex items-baseline gap-2 text-ink">
        {title}
        {count !== undefined && count !== null && (
          <span className="t-cap tabular text-ink-3">{count}</span>
        )}
      </h2>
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
  "t-head flex min-h-11 min-w-11 shrink-0 items-center justify-center rounded-md border border-edge-2 px-2.5 text-act-ink outline-none focus-visible:outline-2 focus-visible:outline-act-ink active:opacity-60 [@media(hover:hover)]:hover:opacity-70";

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
        description="Snap its label and it lands here."
        action={
          <Button asChild>
            <Link href="/add?mode=bottle" underline="none">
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
              className="t-body flex h-11 items-center gap-2 rounded-md border border-edge-2 px-3 text-ink outline-none transition-colors duration-(--ca-dur-micro) ease-standard focus-visible:outline-2 focus-visible:outline-act-ink active:bg-sel [@media(hover:hover)]:hover:bg-raised"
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
