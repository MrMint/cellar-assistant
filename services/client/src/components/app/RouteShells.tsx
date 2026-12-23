import type { ReactNode } from "react";
import {
  ChevronLeft,
  ChevronRight,
  Info,
  Love,
  MapIcon,
  More,
  Share,
  Star,
  WantToTry,
} from "@/components/app/icons";
import { LoadingShell, ShellBlocks } from "@/components/app/LoadingShell";
import { Page } from "@/components/app/Page";
import { Skeleton } from "@/components/ui/skeleton";
import { cn } from "@/lib/utils";

/**
 * Loading shells shared by page families (X24): one per *shape*, not one per
 * route, so the ~50 `loading.tsx` files that use them are each a single line.
 * Every shell draws its page's bar where `AppBar` draws it (Back as AppBar's
 * chevron at the left edge (F-49), the title in `t-title`, trailing actions as 44 pt slots) and
 * grey blocks where the data lands, so the swap to the real page does not
 * jump. A title the shell knows (a static "Favorites") is real text; one
 * from data (a list's name) is a block, never a guess.
 *
 * Server components, like `LoadingShell`: `loading.tsx` renders them.
 */

/** `AppBar`'s row, inert: Back, the title, and `actions` trailing slots. */
export function ShellBar({
  title,
  back = true,
  actions = 0,
}: {
  /** Static title text; `undefined` draws a block (a title from data). */
  title?: string;
  back?: boolean;
  actions?: number;
}) {
  return (
    <div className="flex min-h-11 items-center gap-1">
      {back && (
        <span className="-ml-3 flex size-11 shrink-0 items-center justify-center text-ink-2">
          <ChevronLeft aria-hidden className="size-5" />
        </span>
      )}
      <div className="min-w-0 flex-1">
        {title === undefined ? (
          <ShellBlocks>
            <Skeleton className="h-6 w-1/2" />
          </ShellBlocks>
        ) : (
          <p className="t-title m-0 truncate text-ink">{title}</p>
        )}
      </div>
      {Array.from({ length: actions }, (_, i) => (
        <span
          // biome-ignore lint/suspicious/noArrayIndexKey: fixed placeholder slots
          key={i}
          className="flex size-11 shrink-0 items-center justify-center text-ink-3"
        >
          {i === actions - 1 ? <More aria-hidden className="size-5" /> : null}
        </span>
      ))}
    </div>
  );
}

const ROWS = [1, 2, 3, 4, 5, 6];

/** An `InsetSection`'s card of 56 pt `ListRow`s, as blocks. */
export function ShellRows({
  count = 6,
  media = true,
}: {
  count?: number;
  /** A 40 pt leading thumbnail or avatar on each row. */
  media?: boolean;
}) {
  return (
    <div className="flex flex-col divide-y divide-rule overflow-hidden rounded-md border border-edge bg-card">
      {ROWS.slice(0, count).map((i) => (
        <div key={i} className="flex min-h-14 items-center gap-3 px-4 py-2">
          {media && <Skeleton className="size-10 shrink-0 rounded-sm" />}
          <div className="flex min-w-0 flex-1 flex-col gap-1.5">
            <Skeleton className="h-4 w-[60%]" />
            <Skeleton className="h-3 w-[35%]" />
          </div>
        </div>
      ))}
    </div>
  );
}

/**
 * A list page: the bar, an optional control row (segment, chips), an optional
 * count line, then rows or a tile grid. Favorites, Friends, Rankings, Want to
 * try, Needs details, Settings, a recipe's versions, a menu scan.
 */
export function ListPageShell({
  label,
  title,
  back = true,
  actions = 0,
  wide = false,
  controls = [],
  caption = false,
  body = "rows",
  leading = false,
}: {
  label: string;
  title?: string;
  back?: boolean;
  actions?: number;
  wide?: boolean;
  /** Control rows under the bar, top to bottom. */
  controls?: ("segment" | "chips" | "search")[];
  /** A "N saved" count line above the list. */
  caption?: boolean;
  body?: "rows" | "tiles";
  /** From `md`, the column starts at the header title's edge (R-483). */
  leading?: boolean;
}) {
  return (
    <LoadingShell label={label}>
      <Page wide={wide} className={cn("gap-4", leading && "md:mx-0 md:px-4")}>
        <ShellBar title={title} back={back} actions={actions} />
        <ShellBlocks className="flex flex-col gap-4">
          {controls.map((control, i) => (
            <ShellControl
              // biome-ignore lint/suspicious/noArrayIndexKey: a fixed list
              key={i}
              kind={control}
            />
          ))}
          {caption && <Skeleton className="h-4 w-24" />}
          {body === "rows" ? (
            <ShellRows />
          ) : (
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 md:grid-cols-4">
              {ROWS.map((i) => (
                <Skeleton key={i} className="aspect-[3/4] w-full rounded-lg" />
              ))}
            </div>
          )}
        </ShellBlocks>
      </Page>
    </LoadingShell>
  );
}

function ShellControl({ kind }: { kind: "segment" | "chips" | "search" }) {
  if (kind === "segment")
    return <Skeleton className="h-11 w-full rounded-md" />;
  if (kind === "search")
    return <Skeleton className="h-11 w-full rounded-full" />;
  return (
    <div className="flex gap-2 overflow-hidden">
      {[1, 2, 3, 4].map((i) => (
        <Skeleton key={i} className="h-9 w-20 shrink-0 rounded-full" />
      ))}
    </div>
  );
}

/**
 * A form page (every add and edit route): the bar, then labelled fields and
 * the primary button's place.
 */
export function FormPageShell({
  label,
  title,
  back = true,
  fields = 4,
  className,
}: {
  label: string;
  title?: string;
  back?: boolean;
  fields?: number;
  className?: string;
}) {
  return (
    <LoadingShell label={label}>
      <Page className={cn("gap-4", className)}>
        <ShellBar title={title} back={back} />
        <ShellBlocks className="flex flex-col gap-5">
          {ROWS.slice(0, fields).map((i) => (
            <div key={i} className="flex flex-col gap-2">
              <Skeleton className="h-4 w-24" />
              <Skeleton className="h-11 w-full rounded-md" />
            </div>
          ))}
          <Skeleton className="h-11 w-full rounded-md" />
        </ShellBlocks>
      </Page>
    </LoadingShell>
  );
}

/** A section title and a grid of cards (`CollectionSection`'s columns). */
function ShellCardSection({ title }: { title?: ReactNode }) {
  return (
    <div className="flex flex-col gap-3">
      {/* A title that is a guess is a placeholder too: it goes with the rest
          when the shell gives up (H-27). */}
      {title === undefined ? (
        <ShellBlocks className="flex min-h-11 items-center">
          <Skeleton className="h-6 w-28" />
        </ShellBlocks>
      ) : (
        <div className="flex min-h-11 items-center">{title}</div>
      )}
      <ShellBlocks className="grid grid-cols-1 gap-4 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4">
        {[1, 2].map((i) => (
          <Skeleton key={i} className="h-36 w-full rounded-lg" />
        ))}
      </ShellBlocks>
    </div>
  );
}

/**
 * The Lists index's three pinned pages (RA-18, Social-Lists round 8): Top
 * rated, Favorites and Want to try, as compact 48 px rows in one card with
 * their glyph and chevron. Their names are known, so they are real text from
 * the first frame (STATES-6); the counts come with the data, so they are
 * blank until then.
 */
const LIST_PINS = [
  { name: "Top rated", glyph: Star },
  { name: "Favorites", glyph: Love },
  { name: "Want to try", glyph: WantToTry },
] as const;

function ShellPins() {
  return (
    <div
      data-slot="shell-pins"
      className="flex flex-col overflow-hidden rounded-lg bg-card"
    >
      {LIST_PINS.map(({ name, glyph: Glyph }, index) => (
        // `ListPins`' row: only the divider is inset, never the row (H-27).
        <div
          key={name}
          className="relative flex min-h-12 items-center gap-4 pr-3 pl-4"
        >
          {index > 0 && (
            <span
              aria-hidden
              className="absolute top-0 right-0 left-13 h-px bg-edge"
            />
          )}
          <Glyph aria-hidden className="size-5 shrink-0 text-glyph" />
          <p className="t-body m-0 min-w-0 flex-1 truncate text-ink">{name}</p>
          <ChevronRight aria-hidden className="size-5 shrink-0 text-ink-3" />
        </div>
      ))}
    </div>
  );
}

/**
 * `/tier-lists` (`TierListsPage`): the "Lists" heading, the three pinned
 * pages, then the Yours, friends and Discover sections of list cards. "New
 * list" shows only when the viewer has lists, so the shell leaves it out.
 */
export function TierListsShell() {
  return (
    <LoadingShell label="your lists" className="flex flex-col gap-6">
      <div className="flex min-h-11 items-center">
        <p className="t-large m-0 text-ink">Lists</p>
      </div>
      <ShellPins />
      <ShellCardSection title={<p className="t-head m-0 text-ink">Yours</p>} />
      <ShellCardSection />
    </LoadingShell>
  );
}

/** A tool slot on the list page's tab row, dimmed while it loads. */
const LIST_TOOLS = [
  { name: "Map", glyph: MapIcon },
  { name: "Share", glyph: Share },
  { name: "Details", glyph: Info },
] as const;

/**
 * One tier list (`TierListViewPage`; Tier-list `loading`): Back, the list's
 * name and meta line as blocks, the Ranked / Insights tabs and the Map,
 * Share and Details tools dimmed (they answer once the list is here), then
 * skeleton rows beside a skeleton rail. No dock: it waits for the list.
 */
export function TierListShell() {
  return (
    <LoadingShell
      label="the list"
      className="mx-auto flex w-full max-w-[800px] flex-col gap-4"
    >
      <div className="flex min-h-11 items-center gap-1">
        <span className="-ml-3 flex size-11 items-center justify-center text-ink-2">
          <ChevronLeft aria-hidden className="size-5" />
        </span>
        <div className="flex-1" />
      </div>
      <ShellBlocks className="flex flex-col gap-2">
        <Skeleton className="h-8 w-2/3" />
        <Skeleton className="h-4 w-32" />
      </ShellBlocks>
      <div
        data-slot="shell-list-tabs"
        className="flex min-h-11 items-center gap-1 text-ink-3"
      >
        <p className="t-body m-0 px-3">Ranked</p>
        <p className="t-body m-0 px-3">Insights</p>
        <div className="flex-1" />
        {LIST_TOOLS.map(({ name, glyph: Glyph }) => (
          <span
            key={name}
            className="flex size-11 shrink-0 items-center justify-center"
          >
            <Glyph aria-hidden className="size-5" />
          </span>
        ))}
      </div>
      <ShellBlocks className="flex gap-3">
        <Skeleton
          data-slot="shell-rail"
          className="w-1.5 shrink-0 self-stretch rounded-full"
        />
        <div className="min-w-0 flex-1">
          <ShellRows count={5} />
        </div>
      </ShellBlocks>
    </LoadingShell>
  );
}

/** A brand (`BrandDetails`): its name, the About card, then its drinks. */
export function BrandShell() {
  return (
    <LoadingShell label="the brand">
      <Page wide className="gap-4">
        <ShellBar />
        <ShellBlocks className="flex flex-col gap-4">
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            <div className="flex flex-col gap-3 rounded-lg border border-line bg-card p-4">
              <Skeleton className="h-6 w-20" />
              <div className="flex items-start gap-3">
                <Skeleton className="size-16 shrink-0 rounded-md" />
                <div className="flex flex-1 flex-col gap-2">
                  <Skeleton className="h-6 w-24 rounded-full" />
                  <Skeleton className="h-4 w-full" />
                  <Skeleton className="h-4 w-3/4" />
                </div>
              </div>
            </div>
          </div>
          <Skeleton className="h-6 w-20" />
          <ShellRows count={4} />
        </ShellBlocks>
      </Page>
    </LoadingShell>
  );
}

/**
 * `/recap` (`RecapDeck`): the crumb and the share slot, then the
 * one tall story card a phone shows (three columns from `md`).
 */
export function RecapShell() {
  return (
    <LoadingShell label="your recap" className="flex flex-col gap-4">
      <ShellBlocks className="flex min-h-11 items-center justify-between gap-2">
        <Skeleton className="h-4 w-28" />
        <Skeleton className="size-11 rounded-full" />
      </ShellBlocks>
      <ShellBlocks className="grid grid-cols-1 gap-4 md:grid-cols-3">
        <Skeleton className="h-[70dvh] w-full rounded-lg md:h-96" />
        <Skeleton className="hidden h-96 w-full rounded-lg md:block" />
        <Skeleton className="hidden h-96 w-full rounded-lg md:block" />
      </ShellBlocks>
    </LoadingShell>
  );
}
