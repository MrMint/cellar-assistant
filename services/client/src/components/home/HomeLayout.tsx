import type { ReactNode } from "react";
import { EmptyState } from "@/components/app/EmptyState";
import {
  Add,
  ChevronRight,
  ICON_STROKE,
  Leaderboard,
  Lists,
  Love,
  Place,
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
 * column, then the right one (Home-desktop § Accessibility). From `lg`
 * You're at holds the height of "Where are you?" and its buttons (88), so
 * Open and Near stay put when it arrives (DESK-37).
 */
export const HOME_ORDER = {
  where: "order-1 lg:min-h-22",
  // 12 under You're at, whose answer it follows (Drink-tonight `home`).
  tonight: "order-2 -mt-3 lg:-mt-5",
  chips: "order-3",
  toFinish: "order-4",
  nearAtPlace: "order-5",
  open: "order-6",
  nearAfterOpen: "order-7",
  start: "order-8",
  activity: "order-9",
} as const;

/**
 * VB-3: while Near's place is held (`NearHold`), what comes under it is not
 * drawn: how tall Near will be is not known yet, and nothing already drawn
 * may move when it is. "marked" is the server's hold, which counts only once
 * the page's script has read a picked place (`WHERE_KIND_SCRIPT`), and only
 * until `NearLimit` marks `<html>` with `data-near-over`.
 */
const UNDER_NEAR =
  "group-has-[[data-near-hold=on]]/home:hidden [:root:not([data-near-over])[data-where=place]_&]:group-has-[[data-near-hold=marked]]/home:hidden";

/**
 * T3: there may be no Drink tonight row, so until the server says (its
 * fallback's mark, in the server's HTML only) what comes under it is not
 * drawn, rather than drawn and moved. `!` over a slot's own `flex`. From `lg`
 * only the right column is under it.
 */
const UNDER_TONIGHT = "group-has-[[data-tonight-pending]]/home:hidden!";
const UNDER_TONIGHT_PHONE =
  "max-lg:group-has-[[data-tonight-pending]]/home:hidden!";

/** Each slot's own rules, past its place. */
const SLOT_RULES: Partial<Record<keyof typeof HOME_ORDER, string>> = {
  // R-232: nothing to finish leaves its box (a link's target) and no gap.
  toFinish: cn("has-[>#waiting:empty]:hidden", UNDER_TONIGHT_PHONE),
  chips: UNDER_TONIGHT_PHONE,
  // A hold the page's script has not called for takes no gap either (nor
  // does the `template` a streaming boundary leaves). "Not at a place" has no
  // Near here, whatever the server answered from where you stand.
  nearAtPlace: cn(
    UNDER_TONIGHT,
    "[&:not(:has(>:not([data-near-hold=marked],[data-near-pending],template)))]:hidden [[data-where=none]_&]:has-[>[data-near-pending=nowhere]]:hidden [[data-where=place]_&]:has-[>[data-near-hold=marked]]:flex",
    // VL-2: past the limit, a Near with no room held goes under what is drawn.
    "[:root[data-near-over=all]:not([data-where=place])_&]:order-last",
  ),
  open: cn(UNDER_NEAR, UNDER_TONIGHT),
  nearAfterOpen: cn(
    UNDER_NEAR,
    UNDER_TONIGHT,
    "max-lg:[&:not(:has(>:not([data-near-pending],template)))]:hidden",
    // VL-2: a Near that comes once Activity is drawn goes under it.
    "max-lg:has-[[data-near-late]]:order-10 max-lg:[[data-near-over=all]_&]:order-10",
  ),
  // Under Near on a phone only; from `lg` it is the other column's.
  activity: cn(
    UNDER_TONIGHT_PHONE,
    "max-lg:group-has-[[data-near-hold=on]]/home:hidden max-lg:[:root:not([data-near-over])[data-where=place]_&]:group-has-[[data-near-hold=marked]]/home:hidden [:root:not([data-near-over])_&]:max-lg:group-has-[[data-near-pending=always]]/home:hidden max-lg:[:root:not([data-near-over])[data-where=none]_&]:group-has-[[data-near-pending=nowhere]]/home:hidden",
  ),
};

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
        "flex min-w-0 flex-col lg:order-none",
        // A boundary that streamed in with nothing leaves its `template`.
        "[&:not(:has(>:not(template,script)))]:hidden",
        HOME_ORDER[at],
        className,
        SLOT_RULES[at],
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
      className="group/home flex flex-col gap-6 lg:grid lg:grid-cols-[minmax(0,720fr)_minmax(0,520fr)] lg:items-start lg:gap-12"
    >
      <div
        data-slot="home-main"
        className="contents lg:flex lg:min-w-0 lg:flex-col lg:gap-6"
      >
        {left}
      </div>
      {/* At a place, Near <place> comes first and Open stays under it, as on
          a phone (HOME-22, L14; F-182). */}
      <div
        data-slot="home-side"
        className="contents lg:flex lg:min-w-0 lg:flex-col lg:gap-8"
      >
        {right}
      </div>
    </div>
  );
}

/**
 * A Home section's head: its name in t-section (R-478), its count in ink-3, and one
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
        <h2 id={id} className="t-section m-0 text-ink">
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
 * The "See all" on a section head, as Cellars draws it (DESK-38): ink text
 * and a {@link SeeAllChevron}, 44 tall, in a 3:1 edge-2 outline (FR-1, F-183:
 * every worded control keeps a boundary, as #914 did for Cellars' See all). Its box ends at the 16 px gutter (F-130: a `-mr-2`
 * pulled it 8 px past).
 */
export const SEE_ALL_CLASS =
  "t-head flex min-h-11 min-w-11 shrink-0 items-center justify-center gap-1 rounded-md border border-edge-2 pr-2 pl-3 text-ink outline-none focus-visible:outline-2 focus-visible:outline-solid focus-visible:outline-act-ink active:opacity-60 [@media(hover:hover)]:hover:opacity-70";

/** The chevron after "See all" and "Map". */
export function SeeAllChevron() {
  return (
    <ChevronRight
      aria-hidden
      strokeWidth={ICON_STROKE}
      className="size-4 text-ink-3"
    />
  );
}

/** What else a new person can start with, quieter than Add an item (START-8). */
const FIRST_DOORS = [
  { label: "Start a list", href: "/tier-lists/add", icon: Lists },
  { label: "Find places near you", href: "/map", icon: Place },
] as const;

/**
 * The new-person Home (Landing first-run, HOM-16, STATES-7): the bottle in
 * a disc, one line, and the one solid way on, Add an item; under it two
 * quiet rows, a list and the map (START-8). No You're-at block and no
 * shortcuts over it. The count line above reads "No items yet".
 */
export function NewPersonHero() {
  return (
    <section
      aria-label="Start with one item"
      data-slot="new-person"
      className="flex flex-col items-center gap-6 pt-4"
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
            <span className="lg:hidden">
              Snap its label or type it, and it lands here.
            </span>
            <span className="hidden lg:inline">
              Snap its label, type it, or drop a photo here.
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
      <ul className="m-0 flex w-full max-w-sm list-none flex-col divide-y divide-rule overflow-hidden rounded-md bg-card p-0">
        {FIRST_DOORS.map(({ label, href, icon: Icon }) => (
          <li key={href}>
            <PressLink
              href={href}
              className="t-body flex min-h-13 items-center gap-3 px-3 text-ink outline-none focus-visible:outline-2 focus-visible:outline-solid focus-visible:-outline-offset-2 focus-visible:outline-act-ink active:bg-sel [@media(hover:hover)]:hover:bg-raised"
            >
              <Icon
                aria-hidden
                strokeWidth={ICON_STROKE}
                className="size-5 shrink-0 text-ink-2"
              />
              <span className="flex-1">{label}</span>
              <SeeAllChevron />
            </PressLink>
          </li>
        ))}
      </ul>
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
