"use client";

import { useCallback, useRef, useState } from "react";
import { EmptyState } from "@/components/app/EmptyState";
import { Add, ICON_STROKE, Lists, Offline } from "@/components/app/icons";
import { afterHistorySettles } from "@/components/app/overlays/layers";
import { MeAvatar } from "@/components/app/TabBar";
import {
  SECTION_TITLES,
  type SectionKey,
} from "@/components/common/CollectionSection";
import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/ui/spinner";
import type { ApiFailure } from "@/lib/api/result";
import { unwrapResult } from "@/lib/api/result";
import { feedback } from "@/lib/feedback";
import { type Page, pageOf } from "@/lib/paging/paged-connection";
import { usePagedConnection } from "@/lib/paging/use-paged-connection";
import { cn } from "@/lib/utils";
import { CompactListsBar, useScrolledAway } from "./lists/CompactListsBar";
import { ListCard } from "./lists/ListCard";
import { ListPins } from "./lists/ListPins";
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

/**
 * Yours, with nothing in it yet (Social-Lists lists-empty, LST-56): the
 * pins stay above, then the disc, "No lists yet" and the one solid New list.
 */
function NoListsYet({ onNew }: { onNew: () => void }) {
  return (
    <EmptyState
      className="pt-24 [&_[data-slot=empty-title]]:t-title [&_[data-slot=empty-title]]:font-light"
      illustration={
        <span className="flex size-24 items-center justify-center rounded-full bg-card">
          <Lists
            aria-hidden
            strokeWidth={ICON_STROKE}
            className="size-9 text-glyph"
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
      data-section={section}
      className="flex flex-col gap-3"
    >
      <div className="flex items-baseline gap-2">
        <h2 className="t-title m-0 font-light text-ink">{title}</h2>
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
          className={cn(
            "m-0 grid list-none grid-cols-1 gap-4 p-0 md:grid-cols-2",
            mine ? "lg:grid-cols-3" : "xl:grid-cols-3",
          )}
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

/**
 * `/tier-lists` (Social-Lists 01): "Lists" with an outlined New list (the
 * teal primary belongs to the content), the pinned Top rated / Favorites /
 * Want to try, then Yours (most recently changed first, Q-80: the server's
 * `content_updated_at desc`), From friends and Discover (compact cards). A
 * stranger's list never sits among yours. The header's New list stays on
 * a first run too (LST-56), beside the empty state's solid one.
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
  // FI3-25: the compact bar once the large title has scrolled away.
  const headerRef = useRef<HTMLElement | null>(null);
  const compact = useScrolledAway(headerRef);
  return (
    <div className="flex flex-col gap-6">
      <CompactListsBar show={compact} />
      <header
        ref={headerRef}
        className="flex min-h-11 items-center justify-between gap-3"
      >
        <h1 className="t-large m-0 text-ink">Lists</h1>
        <div className="flex shrink-0 items-center gap-2">
          <Button variant="outline" onClick={openNew}>
            <Add aria-hidden strokeWidth={ICON_STROKE} />
            New list
          </Button>
          {/* Me on a phone (RA-18 (1), L41); the rail has it from `md`. */}
          <MeAvatar className="-mr-1.5 md:hidden" />
        </div>
      </header>
      <ListPins counts={pins} />
      {(["MINE", "FRIENDS", "DISCOVER"] as const).map((section) => (
        <ListsSection
          key={section}
          section={section}
          seed={sections[section]}
          onNew={openNew}
        />
      ))}
      <NewListSheet open={newOpen} onOpenChange={onNewOpenChange} />
    </div>
  );
}
