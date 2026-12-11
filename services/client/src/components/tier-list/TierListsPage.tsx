"use client";

import { useRouter } from "next/navigation";
import { useCallback, useRef, useState, useTransition } from "react";
import { EmptyState } from "@/components/app/EmptyState";
import {
  Add,
  ChevronRight,
  ICON_STROKE,
  Lists,
  Offline,
} from "@/components/app/icons";
import {
  type KeyGroup,
  useAppKey,
  usePageKeys,
} from "@/components/app/overlays/app-keys";
import { afterHistorySettles } from "@/components/app/overlays/layers";
import { MeAvatar } from "@/components/app/TabBar";
import { stepCard } from "@/components/cellar/Cellars";
import {
  SECTION_TITLES,
  type SectionKey,
} from "@/components/common/CollectionSection";
import { DesktopHeaderContent } from "@/components/shell/DesktopHeader";
import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/ui/spinner";
import { breakpointUp, useMediaQuery } from "@/hooks/useMediaQuery";
import { useOnlineStatus } from "@/hooks/useOnlineStatus";
import type { ApiFailure } from "@/lib/api/result";
import { unwrapResult } from "@/lib/api/result";
import { feedback } from "@/lib/feedback";
import { type Page, pageOf } from "@/lib/paging/paged-connection";
import { usePagedConnection } from "@/lib/paging/use-paged-connection";
import { cn } from "@/lib/utils";
import { CompactListsBar, useScrolledAway } from "./lists/CompactListsBar";
import { ListCard } from "./lists/ListCard";
import { ListPins, PIN_PANEL, PIN_ROW, PinDivider } from "./lists/ListPins";
import { NewListSheet } from "./lists/ListSheets";
import {
  type ListCardData,
  type ListPinCounts,
  listsIndexQueryFor,
} from "./lists/queries";

/** One section's server-rendered first page, or why there is none. */
export type TierListSectionSeed = {
  page: Page<ListCardData>;
  failure: ApiFailure | null;
};

const SECTIONS: readonly SectionKey[] = ["MINE", "FRIENDS", "DISCOVER"];

/** The section's anchor, for the Sections jump list (`#lists-friends`). */
export const sectionAnchor = (section: SectionKey): string =>
  `lists-${section.toLowerCase()}`;

/**
 * The Sections jump list (Lists-desktop `index`, DSB-44): each section that
 * has lists, with how many, in the page's order. A section that failed or
 * holds nothing is not a place to jump to.
 */
export const jumpSections = (
  sections: Record<SectionKey, TierListSectionSeed>,
): { section: SectionKey; title: string; count: number }[] =>
  SECTIONS.flatMap((section) => {
    const seed = sections[section];
    if (seed.failure !== null) return [];
    const count = Math.max(seed.page.totalCount ?? 0, seed.page.rows.length);
    return count === 0
      ? []
      : [{ section, title: SECTION_TITLES[section], count }];
  });

/** Every section failed: the index draws its one error (`index-error`). */
export const indexFailed = (
  sections: Record<SectionKey, TierListSectionSeed>,
): boolean => SECTIONS.every((section) => sections[section].failure !== null);

/** The index's own keys, beside Anywhere (Lists-desktop § Keys). */
export const LISTS_INDEX_KEYS: KeyGroup = {
  title: "On Lists",
  rows: [
    { keys: "J K", does: "Next or previous list" },
    { keys: "Enter", does: "Open it" },
    { keys: "C", does: "New list" },
    { keys: "/", does: "Search lists" },
  ],
};

const CARD_LINKS = '[data-slot="list-card"] h3 a';

/**
 * J / K (and the arrows, once a card has focus) walk the list cards in
 * reading order, as on the Cellars index (W-b-8); Enter opens the focused
 * card, as a link does. With no card focused, J takes the first and K the
 * last; an arrow then is the page's to scroll. Whether it moved.
 */
export const stepListCard = (by: 1 | -1, arrow: boolean): boolean => {
  const links = Array.from(document.querySelectorAll<HTMLElement>(CARD_LINKS));
  const next = stepCard(links, document.activeElement, by, arrow);
  if (next === null) return false;
  next.focus();
  next.scrollIntoView?.({ block: "nearest" });
  return true;
};

/**
 * Yours, with nothing in it yet (Social-Lists lists-empty, LST-56;
 * Lists-desktop `index-empty`, DSB-49): the disc, "No lists yet" and the
 * one solid New list.
 */
function NoListsYet({ onNew }: { onNew: () => void }) {
  return (
    <EmptyState
      className="pt-24 [&_[data-slot=empty-title]]:t-title [&_[data-slot=empty-title]]:font-light md:[&_[data-slot=empty-title]]:t-section-sm"
      illustration={
        <span className="flex size-24 items-center justify-center rounded-full bg-card">
          <Lists
            aria-hidden
            strokeWidth={ICON_STROKE}
            className="size-9 text-glyph md:size-12"
          />
        </span>
      }
      title="No lists yet"
      action={
        <Button
          onClick={() => {
            feedback("tick");
            onNew();
          }}
        >
          New list
        </Button>
      }
    />
  );
}

/**
 * Every section failed (Lists-desktop `index-error`): the disc, "Couldn't
 * load your lists", why, and Try again, which reads the page again.
 */
function IndexError() {
  const router = useRouter();
  const online = useOnlineStatus();
  const [retrying, startRetry] = useTransition();
  return (
    <div
      role="alert"
      data-slot="lists-index-error"
      className="flex flex-col items-center gap-3 px-6 pt-24 text-center"
    >
      <span className="mb-2 flex size-24 items-center justify-center rounded-full bg-card">
        <Offline
          aria-hidden
          strokeWidth={ICON_STROKE}
          className="size-9 text-glyph md:size-12"
        />
      </span>
      <p className="t-title m-0 font-light text-ink md:t-section-sm">
        Couldn’t load your lists
      </p>
      <span className="t-cap text-ink-2">
        {online ? "The server didn’t answer" : "You’re offline"}
      </span>
      <Button
        variant="outline"
        disabled={retrying}
        aria-busy={retrying || undefined}
        onClick={() => startRetry(() => router.refresh())}
      >
        {retrying && <Spinner aria-hidden />}
        Try again
      </Button>
    </div>
  );
}

/** A section that failed: what happened and the one way out (KIT § 4). */
function SectionError({
  onRetry,
  retrying,
}: {
  onRetry: () => void;
  retrying: boolean;
}) {
  return (
    <div
      role="alert"
      className="flex min-h-14 items-center gap-3 rounded-lg border border-edge bg-card py-2 pr-2 pl-4"
    >
      <Offline
        aria-hidden
        strokeWidth={ICON_STROKE}
        className="size-5 shrink-0 text-ink-3"
      />
      <span className="t-body min-w-0 flex-1 text-ink">
        Couldn’t load these
      </span>
      <Button
        variant="quiet"
        disabled={retrying}
        aria-busy={retrying || undefined}
        onClick={onRetry}
      >
        {retrying && <Spinner aria-hidden />}
        Try again
      </Button>
    </div>
  );
}

/** The Sections panel under the pins, from `md` (DSB-44). */
function SectionsNav({
  sections,
}: {
  sections: ReturnType<typeof jumpSections>;
}) {
  if (sections.length === 0) return null;
  return (
    <nav aria-label="Sections on this page" className="hidden md:block">
      <ul data-slot="list-sections" className={PIN_PANEL}>
        {sections.map(({ section, title, count }, index) => (
          <li key={section} className="relative">
            {index > 0 && <PinDivider />}
            <a
              href={`#${sectionAnchor(section)}`}
              // F-73 (QACHECK-1): the name starts with the visible "Yours 5"
              // as one run (no comma between), then says what 5 counts.
              aria-label={`${title} ${count} ${count === 1 ? "list" : "lists"}`}
              className={cn(PIN_ROW, "text-ink no-underline")}
            >
              <span className="t-body min-w-0 flex-1">{title}</span>
              <span className="t-cap tabular text-ink-3">{count}</span>
              <ChevronRight
                aria-hidden
                strokeWidth={ICON_STROKE}
                className="size-4 shrink-0 text-ink-3"
              />
            </a>
          </li>
        ))}
      </ul>
    </nav>
  );
}

function ListsSection({
  section,
  seed,
  onNew,
}: {
  section: SectionKey;
  seed: TierListSectionSeed;
  onNew: () => void;
}) {
  const list = usePagedConnection({
    query: listsIndexQueryFor(section),
    variables: (args: SectionKey, after) => ({
      after,
      section: args,
    }),
    select: (data) =>
      pageOf(
        unwrapResult(data?.myTierLists, "TierListConnection"),
        (edge) => edge.node,
      ),
    initial: seed.page,
    initialFailure: seed.failure,
    initialArgs: section,
  });
  const mine = section === "MINE";
  if (list.rows.length === 0 && list.failure === null) {
    // LST-56: an empty Yours is the screen's empty state, with no heading.
    return mine ? (
      <section aria-label="Your lists" data-section={section}>
        <NoListsYet onNew={onNew} />
      </section>
    ) : null;
  }
  const title = SECTION_TITLES[section];
  const count = Math.max(list.totalCount ?? 0, list.rows.length);
  return (
    <section
      // The board names Yours' region "Your lists", the others by title.
      aria-label={mine ? "Your lists" : title}
      id={sectionAnchor(section)}
      data-section={section}
      className="flex scroll-mt-24 flex-col gap-3"
    >
      <div className="flex items-baseline gap-2">
        <h2 className="t-title m-0 font-light text-ink md:t-section">
          {title}
        </h2>
        {list.failure === null && (
          <span className="t-cap tabular text-ink-3">{count}</span>
        )}
      </div>
      {list.failure !== null ? (
        <SectionError
          retrying={list.status === "resetting"}
          onRetry={() => void list.reset(section, { fresh: true })}
        />
      ) : (
        <ul
          data-slot="list-grid"
          // Lists-desktop: one grid for every section, cards at least 300.
          className="m-0 grid list-none grid-cols-1 gap-4 p-0 md:grid-cols-[repeat(auto-fill,minmax(300px,1fr))]"
        >
          {list.rows.map((row) => (
            <li key={row.id} className="min-w-0">
              <ListCard list={row} mine={mine} />
            </li>
          ))}
        </ul>
      )}
      {list.canLoadMore && (
        <Button
          variant="quiet"
          className="self-center"
          disabled={list.status === "loadingMore"}
          aria-busy={list.status === "loadingMore" || undefined}
          onClick={() => void list.loadMore()}
        >
          {list.status === "loadingMore" && <Spinner aria-hidden />}
          Show more
          <span className="sr-only"> in {title}</span>
        </Button>
      )}
    </section>
  );
}

/**
 * New list's open state. Closing drops `?new=1`, so a reload or Back does
 * not reopen it; it waits for the sheet's Back, or that Back lands on
 * `?new=1` (F-81). The drop rewrites the address in place
 * (`history.replaceState`, which Next keeps in step), never a router
 * navigation: Create closes the sheet and then pushes the new list, and a
 * router replace queued on that close raced the push and kept the index
 * (H5-126).
 */
export function useNewListOpen(
  startNew: boolean,
): readonly [boolean, (open: boolean) => void] {
  const [open, setOpen] = useState(startNew);
  const onOpenChange = useCallback(
    (next: boolean) => {
      setOpen(next);
      if (!next && startNew) {
        afterHistorySettles(() => {
          const url = new URL(window.location.href);
          if (url.pathname !== "/tier-lists") return;
          if (!url.searchParams.has("new")) return;
          url.searchParams.delete("new");
          window.history.replaceState(
            null,
            "",
            `${url.pathname}${url.search}${url.hash}`,
          );
        });
      }
    },
    [startNew],
  );
  return [open, onOpenChange] as const;
}

/** C opens New list from `md`; a phone has no such key (Lists-desktop § Keys). */
function useIndexKeys(desktop: boolean, openNew: () => void) {
  usePageKeys(desktop ? LISTS_INDEX_KEYS : null);
  useAppKey("c", () => {
    if (!desktop) return false;
    openNew();
    return true;
  });
  useAppKey("j", () => stepListCard(1, false));
  useAppKey("k", () => stepListCard(-1, false));
  useAppKey("ArrowDown", () => stepListCard(1, true));
  useAppKey("ArrowRight", () => stepListCard(1, true));
  useAppKey("ArrowUp", () => stepListCard(-1, true));
  useAppKey("ArrowLeft", () => stepListCard(-1, true));
}

/**
 * `/tier-lists` (Social-Lists 01; Lists-desktop `index`): the pinned Top
 * rated / Favorites / Want to try, then Yours (most recently changed first,
 * Q-80: the server's `content_updated_at desc`), From friends and Discover.
 * A stranger's list never sits among yours.
 *
 * On a phone "Lists" heads the page with an outlined New list (the teal
 * primary belongs to the content), the pins above the sections. From `md`
 * the desktop header carries "Lists", New list (C) and the "Search lists"
 * field; the pins and the Sections jump list sit in a 280 column beside a
 * grid of cards (DSB-44). The header's New list stays on a first run too
 * (LST-56, DSB-49), beside the empty state's solid one.
 */
export function TierListsPage({
  sections,
  pins = null,
  startNew = false,
}: {
  sections: Record<SectionKey, TierListSectionSeed>;
  /** The pinned rows' counts; `null` draws the rows without them. */
  pins?: ListPinCounts | null;
  /** Open New list on arrival (`/tier-lists/add`, LST-73). */
  startNew?: boolean;
}) {
  // Back from a list lands where the index was: the shell restores it
  // (`app/scroll-restore.ts`).
  const [newOpen, onNewOpenChange] = useNewListOpen(startNew);
  const openNew = () => onNewOpenChange(true);
  const desktop = useMediaQuery(breakpointUp("md"));
  useIndexKeys(desktop, openNew);
  // FI3-25: the compact bar once the large title has scrolled away.
  const headerRef = useRef<HTMLElement | null>(null);
  const compact = useScrolledAway(headerRef);
  const failed = indexFailed(sections);
  const newListButton = (
    <Button variant="outline" onClick={openNew}>
      <Add aria-hidden strokeWidth={ICON_STROKE} />
      New list
    </Button>
  );
  return (
    <div className="flex flex-col gap-6">
      <DesktopHeaderContent
        title="Lists"
        actions={
          <Button variant="outline" onClick={openNew} aria-keyshortcuts="C">
            <Add aria-hidden strokeWidth={ICON_STROKE} />
            New list
          </Button>
        }
        search={{ scope: "lists", placeholder: "Search lists" }}
      />
      <CompactListsBar show={compact} />
      <header
        ref={headerRef}
        className="flex min-h-11 items-center justify-between gap-3 md:hidden"
      >
        <h1 className="t-large m-0 text-ink">Lists</h1>
        <div className="flex shrink-0 items-center gap-2">
          {newListButton}
          {/* Me on a phone (RA-18 (1), L41); the rail has it from `md`. */}
          <MeAvatar className="-mr-1.5 md:hidden" />
        </div>
      </header>
      <div className="flex flex-col gap-6 md:flex-row md:items-start md:gap-8">
        <aside
          aria-label="Pinned"
          className="flex flex-col gap-3 md:w-[280px] md:flex-none"
        >
          {/* Q-41: a failed index keeps the pins, without counts. */}
          <ListPins counts={failed ? null : pins} />
          <SectionsNav sections={failed ? [] : jumpSections(sections)} />
        </aside>
        <div className="flex min-w-0 flex-1 flex-col gap-6 md:gap-8">
          {failed ? (
            <IndexError />
          ) : (
            SECTIONS.map((section) => (
              <ListsSection
                key={section}
                section={section}
                seed={sections[section]}
                onNew={openNew}
              />
            ))
          )}
        </div>
      </div>
      <NewListSheet open={newOpen} onOpenChange={onNewOpenChange} />
    </div>
  );
}
