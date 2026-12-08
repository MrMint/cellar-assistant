"use client";

import { type ReactNode, useId, useMemo, useState } from "react";
import { EmptyState } from "@/components/app/EmptyState";
import { Add, Cellar, ICON_STROKE } from "@/components/app/icons";
import { ShowMore } from "@/components/app/ShowMore";
import { MeAvatar } from "@/components/app/TabBar";
import { sectionPageSize } from "@/components/cellar-api/pagination";
import {
  SECTION_TITLES,
  type SectionKey,
} from "@/components/common/CollectionSection";
import { LoadError, LoadErrorRow } from "@/components/shell/ShellMessage";
import { Button } from "@/components/ui/button";
import type { FragmentOf } from "@/lib/api/graphql";
import type { ApiFailure } from "@/lib/api/result";
import { unwrapResult } from "@/lib/api/result";
import { type Page, pageOf } from "@/lib/paging/paged-connection";
import { usePagedConnection } from "@/lib/paging/use-paged-connection";
import { NewCellarSheet } from "./CellarForm";
import { CellarSegments } from "./CellarSegments";
import { type CellarIndexCardFragment, GetCellarIndexQuery } from "./fragments";
import { CellarIndexCard } from "./list/CellarIndexCard";
import {
  CELLARS_SECTION_HEAD,
  emptyCellarsLast,
  type IndexCard,
  indexCardFromNode,
} from "./list/index-card";

type CellarEdge = {
  cursor: string;
  node: FragmentOf<typeof CellarIndexCardFragment>;
};

/** One section's server-rendered first page, or why there is none. */
export type CellarSectionSeed = {
  page: Page<CellarEdge>;
  failure: ApiFailure | null;
};

interface CellarsProps {
  userId: string;
  sections: Record<SectionKey, CellarSectionSeed>;
  /** The Drink soon panel, read and drawn by the page; none when nothing is due. */
  drinkSoon?: ReactNode;
}

/** A cellar seen on two pages (a page boundary moved) is one card. */
export const uniqueCellarCards = (
  edges: readonly CellarEdge[],
  userId = "",
): IndexCard[] => {
  const seen = new Set<string>();
  return edges.flatMap((edge) => {
    const card = indexCardFromNode(edge.node, userId);
    if (seen.has(card.id)) return [];
    seen.add(card.id);
    return [card];
  });
};

/**
 * New cellar (CEL-3, H5-61): the outlined button, opening the New cellar
 * sheet in place over the index (MC-sheets). `/cellars/add` still renders
 * the same sheet on a cold load.
 */
function NewCellarButton({
  onOpen,
  variant = "outline",
}: {
  onOpen: () => void;
  variant?: "outline" | "default";
}) {
  return (
    <Button
      type="button"
      variant={variant}
      aria-haspopup="dialog"
      onClick={onOpen}
      className="pr-3.5 pl-2.5"
    >
      <Add aria-hidden strokeWidth={ICON_STROKE} />
      New cellar
    </Button>
  );
}

/** First run (Cellars-Shelves `empty`, L3-19): the §4 frame, one solid action. */
function NoCellarsYet({ onNew }: { onNew: () => void }) {
  return (
    <EmptyState
      illustration={<Cellar aria-hidden strokeWidth={1.5} />}
      title="No cellar yet"
      action={<NewCellarButton onOpen={onNew} variant="default" />}
    />
  );
}

const FAILED_WHAT: Record<SectionKey, string> = {
  MINE: "your cellars",
  FRIENDS: "your friends' cellars",
  DISCOVER: "cellars to discover",
};

/**
 * A section of the index (Cellars-Shelves `index`): its head and how many,
 * the cards (one column on a phone, more from md), and "Show more" when
 * there is a next page. Empty cellars sort last (STATES-11). An empty
 * section is not drawn, except Yours, which says how to start. A section
 * that could not load says so with Try again (H5-18: the shared LoadError
 * pattern, `index-error`).
 */
function CellarSectionList({
  section,
  seed,
  userId,
  onNew,
}: {
  section: SectionKey;
  seed: CellarSectionSeed;
  userId: string;
  onNew: () => void;
}) {
  const headingId = useId();
  const list = usePagedConnection({
    query: GetCellarIndexQuery,
    variables: (args: SectionKey, after) => ({
      first: sectionPageSize(args),
      after,
      section: args,
    }),
    select: (data) => pageOf(unwrapResult(data?.myCellars, "CellarConnection")),
    initial: seed.page,
    initialFailure: seed.failure,
    initialArgs: section,
  });
  const cards = useMemo(
    () => emptyCellarsLast(uniqueCellarCards(list.rows, userId)),
    [list.rows, userId],
  );
  const failed = list.failure !== null;
  if (cards.length === 0 && !failed && section !== "MINE") return null;
  const what = FAILED_WHAT[section];
  const retry = () => list.reset(section, { fresh: true });
  if (cards.length === 0 && failed && section === "MINE") {
    return <LoadError what={what} onRetry={retry} />;
  }
  const title = SECTION_TITLES[section];
  const count = Math.max(list.totalCount ?? 0, cards.length);
  return (
    <section
      aria-labelledby={headingId}
      data-section={section}
      className="flex flex-col gap-3"
    >
      <div className="flex min-h-11 items-baseline gap-2 pt-2">
        <h2 id={headingId} className={CELLARS_SECTION_HEAD}>
          {title}
        </h2>
        {count > 0 && <span className="t-cap tabular text-ink-3">{count}</span>}
      </div>
      {cards.length === 0 ? (
        failed ? (
          <LoadErrorRow what={what} onRetry={retry} />
        ) : (
          <NoCellarsYet onNew={onNew} />
        )
      ) : (
        <ul className="m-0 grid list-none grid-cols-1 gap-4 p-0 md:grid-cols-2 lg:grid-cols-3">
          {cards.map((card) => (
            <li key={card.id} className="min-w-0">
              <CellarIndexCard card={card} />
            </li>
          ))}
        </ul>
      )}
      {cards.length > 0 && failed && (
        <LoadErrorRow what={what} onRetry={() => list.loadMore()} />
      )}
      {list.canLoadMore && (
        <ShowMore
          pending={list.status === "loadingMore"}
          onClick={() => void list.loadMore()}
        >
          <span className="sr-only"> in {title}</span>
        </ShowMore>
      )}
    </section>
  );
}

/**
 * `/cellars` (Cellars-Shelves `index`): "Cellars" at the tab root's large
 * weight with an outlined New cellar and Me, the Cellars · Recipes segment,
 * Drink soon (the page reads it; drawn only when something is due), then
 * Yours, From friends and Discover.
 */
export function Cellars({ userId, sections, drinkSoon }: CellarsProps) {
  const [adding, setAdding] = useState(false);
  const openNew = () => setAdding(true);
  return (
    <div className="flex flex-col gap-4">
      <header className="flex min-h-11 items-center gap-3">
        <h1 className="t-large m-0 min-w-0 flex-1 text-ink">Cellars</h1>
        <NewCellarButton onOpen={openNew} />
        {/* Me on a phone (RA-18 (1), L41); the rail has it from `md`. */}
        <MeAvatar className="-mr-1.5 md:hidden" />
      </header>
      <CellarSegments current="cellars" />
      {drinkSoon}
      {(["MINE", "FRIENDS", "DISCOVER"] as const).map((section) => (
        <CellarSectionList
          key={section}
          section={section}
          seed={sections[section]}
          userId={userId}
          onNew={openNew}
        />
      ))}
      <NewCellarSheet open={adding} onOpenChange={setAdding} />
    </div>
  );
}
