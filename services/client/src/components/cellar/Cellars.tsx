"use client";

import { type ReactNode, useId, useMemo, useState } from "react";
import { EmptyState } from "@/components/app/EmptyState";
import { Add, Cellar, ICON_STROKE } from "@/components/app/icons";
import {
  type AppKeyHandler,
  type KeyGroup,
  openAddOr,
  useAppKey,
  usePageKeys,
} from "@/components/app/overlays/app-keys";
import { ShowMore } from "@/components/app/ShowMore";
import { MeAvatar } from "@/components/app/TabBar";
import { useNavigate } from "@/components/app/useNavigate";
import { sectionPageSize } from "@/components/cellar-api/pagination";
import {
  SECTION_TITLES,
  type SectionKey,
} from "@/components/common/CollectionSection";
import { LoadError, LoadErrorRow } from "@/components/shell/ShellMessage";
import { Button } from "@/components/ui/button";
import { breakpointUp, useMediaQuery } from "@/hooks/useMediaQuery";
import type { FragmentOf } from "@/lib/api/graphql";
import type { ApiFailure } from "@/lib/api/result";
import { unwrapResult } from "@/lib/api/result";
import { type Page, pageOf } from "@/lib/paging/paged-connection";
import { usePagedConnection } from "@/lib/paging/use-paged-connection";
import { NewCellarSheet } from "./CellarForm";
import { CellarSegments, CellarsDesktopHeader } from "./CellarSegments";
import { CellarsSearchDoor } from "./CellarsShell";
import { type CellarIndexCardFragment, GetCellarIndexQuery } from "./fragments";
import { AllBottlesRow, doorCells } from "./list/AllBottlesRow";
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
  /** Every bottle's counts, for the way to them; null with one cellar. */
  allBottles?: { bottles: number; open: number } | null;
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
 * New cellar (CEL-3, H5-61, DSA-71): the outlined button, opening the New
 * cellar sheet (a 560 dialog from `md`) in place over the index, by state:
 * the URL does not change (L22). `/cellars/add` draws the same dialog over
 * the index on a cold load.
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
      // RESILIENCE-31: under 360 px it is the glyph, so "Cellars" stays whole.
      className="pr-3.5 pl-2.5 max-[359px]:size-11 max-[359px]:p-0"
    >
      <Add aria-hidden strokeWidth={ICON_STROKE} />
      <span className="max-[359px]:sr-only">New cellar</span>
    </Button>
  );
}

/**
 * Every cellar of yours is empty (Cellars-desktop `index-empty`, Q-32:
 * sign-up makes the starter My Cellar): under the cards, "Nothing in My
 * Cellar yet" ("Nothing left in" once bottles there are finished, as the
 * cellar's own page, V3-22) and one solid Add an item, which opens Add (the dialog from
 * `md`, `/add` on a phone). New cellar stays outlined in the header.
 */
function NothingYet({ cards }: { cards: readonly IndexCard[] }) {
  const navigate = useNavigate();
  const where = cards.length === 1 ? (cards[0]?.name ?? "") : "your cellars";
  const finished = cards.some((card) => card.finished > 0);
  return (
    <div
      data-slot="cellars-nothing-yet"
      className="flex flex-col items-start gap-3 pt-6 md:pt-12"
    >
      <p className="t-title m-0 text-ink md:font-light">
        {finished ? `Nothing left in ${where}` : `Nothing in ${where} yet`}
      </p>
      <Button
        type="button"
        onClick={() => openAddOr((href) => navigate.push(href))}
        className="pr-3.5 pl-2.5"
      >
        <Add aria-hidden strokeWidth={ICON_STROKE} />
        Add an item
      </Button>
    </div>
  );
}

/** No cellar at all (Cellars-Shelves `empty`, L3-19): the §4 frame, one solid action. */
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
    // CELLAR-13: a refresh (a delete, its Undo) brings a new first page to this
    // mounted list; one that failed holds no rows to take.
    followInitial: seed.failure === null,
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
  // F-260 (FR-25): the board's one-word "Yours", as the lists' sections.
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
        <ul
          data-slot="cellar-grid"
          className="m-0 grid list-none grid-cols-1 gap-4 p-0 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4"
        >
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
      {section === "MINE" &&
        !failed &&
        !list.hasNextPage &&
        cards.length > 0 &&
        cards.every((card) => card.bottles === 0) && (
          <NothingYet cards={cards} />
        )}
      {list.hasNextPage && (
        <ShowMore
          pending={list.status !== "idle"}
          onClick={() => void list.loadMore()}
        >
          <span className="sr-only"> in {title}</span>
        </ShowMore>
      )}
    </section>
  );
}

/** The index's own keys, beside Anywhere (Cellars-desktop § Keys). */
export const CELLARS_INDEX_KEYS: KeyGroup = {
  title: "On Cellars",
  rows: [
    { keys: "J K", does: "Next or previous cellar" },
    { keys: "Enter", does: "Open it" },
    { keys: "Shift N", does: "New cellar" },
    { keys: "R", does: "Recipes" },
    { keys: "D", does: "Drink soon, See all" },
  ],
};

const CARD_LINKS = '[data-slot="cellar-card"] a';

/**
 * J / K (and the arrows, once a card has focus) walk the cards in reading
 * order; Enter opens the focused one, as a link does. With no card focused,
 * J takes the first and K the last; an arrow then is the page's to scroll.
 */
export const stepCard = (
  links: readonly HTMLElement[],
  active: Element | null,
  by: 1 | -1,
  arrow: boolean,
): HTMLElement | null => {
  const at = links.findIndex((link) => link === active);
  if (at === -1) {
    if (arrow || links.length === 0) return null;
    return by === 1 ? (links[0] ?? null) : (links[links.length - 1] ?? null);
  }
  return links[Math.min(links.length - 1, Math.max(0, at + by))] ?? null;
};

/**
 * F-77 (C-core-8, L15): the index's keys are the desktop's. Below `md` (a
 * phone, a narrow iPad with a keyboard) each declines, so R never jumps to
 * Recipes and J never takes a card on a layout that draws no keys.
 */
export const deskOnly =
  (desktop: boolean, handler: AppKeyHandler): AppKeyHandler =>
  (event) =>
    desktop ? handler(event) : false;

function useIndexKeys(onNew: () => void) {
  const navigate = useNavigate();
  const desktop = useMediaQuery(breakpointUp("md"));
  usePageKeys(desktop ? CELLARS_INDEX_KEYS : null);
  const step =
    (by: 1 | -1, arrow: boolean): AppKeyHandler =>
    () => {
      const links = Array.from(
        document.querySelectorAll<HTMLElement>(CARD_LINKS),
      );
      const next = stepCard(links, document.activeElement, by, arrow);
      if (next === null) return false;
      next.focus();
      next.scrollIntoView({ block: "nearest" });
      return true;
    };
  useAppKey("j", deskOnly(desktop, step(1, false)));
  useAppKey("k", deskOnly(desktop, step(-1, false)));
  useAppKey("ArrowDown", deskOnly(desktop, step(1, true)));
  useAppKey("ArrowRight", deskOnly(desktop, step(1, true)));
  useAppKey("ArrowUp", deskOnly(desktop, step(-1, true)));
  useAppKey("ArrowLeft", deskOnly(desktop, step(-1, true)));
  // Shift N is New cellar; a plain N goes on to Add (the shell's).
  useAppKey(
    "n",
    deskOnly(desktop, (event) => {
      if (!("shiftKey" in event) || !event.shiftKey) return false;
      onNew();
      return true;
    }),
  );
  useAppKey(
    "r",
    deskOnly(desktop, () => {
      navigate.push("/recipes");
      return true;
    }),
  );
  useAppKey(
    "d",
    deskOnly(desktop, () => {
      if (document.querySelector('[data-slot="drink-soon"]') === null) {
        return false;
      }
      navigate.push("/cellars/drink-soon");
      return true;
    }),
  );
}

/**
 * `/cellars` (Cellars-Shelves `index`; Cellars-desktop `index`): on a phone
 * "Cellars" at the tab root's large weight with an outlined New cellar and
 * Me, then the Cellars · Recipes segment; from `md` all of that is the
 * desktop header's. Then All bottles (from two cellars up), Drink soon (the page reads it; drawn only when
 * something is due), Yours, From friends and Discover.
 */
export function Cellars({
  userId,
  sections,
  allBottles = null,
  drinkSoon,
}: CellarsProps) {
  const [adding, setAdding] = useState(false);
  const openNew = () => setAdding(true);
  useIndexKeys(openNew);
  const mine = uniqueCellarCards(sections.MINE.page.rows, userId);
  return (
    <div className="flex flex-col gap-4">
      <CellarsDesktopHeader
        current="cellars"
        actions={<NewCellarButton onOpen={openNew} />}
      />
      <header className="flex min-h-11 items-center gap-3 md:hidden">
        <h1 className="t-large m-0 min-w-0 flex-1 whitespace-nowrap text-ink">
          Cellars
        </h1>
        <NewCellarButton onOpen={openNew} />
        {/* Me on a phone (RA-18 (1), L41); the rail has it from `md`. */}
        <MeAvatar className="-mr-1.5 md:hidden" />
      </header>
      <CellarSegments current="cellars" className="md:hidden" />
      <CellarsSearchDoor />
      {allBottles !== null && (
        <AllBottlesRow
          {...allBottles}
          finished={mine.some((card) => card.finished > 0)}
          cells={doorCells(mine)}
        />
      )}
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
