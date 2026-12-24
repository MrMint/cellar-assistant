"use client";

import { EmptyState } from "@/components/app/EmptyState";
import {
  Add,
  type AppIcon,
  ChevronRight,
  NoResults,
} from "@/components/app/icons";
import { Link } from "@/components/app/Link";
import { StarGlyph } from "@/components/app/parts/Stars";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { AddHereLink } from "./AddHereLink";
import { CELLARS_SECTION_HEAD } from "./index-card";
import { ListRow, ListTile, type TileSelect } from "./ListTile";
import { LIST_GRID_CLASS } from "./list-grid";
import { formatAverage, type ListSection } from "./model";
import type { PickMarks } from "./picks";

export type ListView = "tiles" | "rows";

/** A section's element id, for jumping between makers. */
export const sectionId = (key: string): string =>
  `cellar-section-${encodeURIComponent(key)}`;

/**
 * The arranged list: each section's header (combined-13: the maker, its
 * count, the owner's average with one gold star; Others draws none,
 * CEL-30), then its tiles or rows. A maker's head is a door to the maker's
 * page with a chevron, then the board's up-and-down "Jump to a maker"
 * control, which opens the jump sheet (F-129, FI2-5; no fold, the board
 * draws none). A group's tiles are the standard tile, two to a row: the
 * wide note tile is the A to Z shelf's alone.
 */
export function ListBody({
  sections,
  view,
  onPeek,
  onOpen,
  selectedKey,
  selectedBy,
  onJump,
  picked = null,
  onPick,
  flat = false,
}: {
  sections: readonly ListSection[];
  view: ListView;
  onPeek: (key: string) => void;
  onOpen?: (key: string) => void;
  selectedKey: string | null;
  selectedBy: TileSelect;
  /** Opens the jump sheet; a maker's head draws its jump control with it. */
  onJump?: () => void;
  /** DSA-81: the ticked tiles while selecting; null when not selecting. */
  picked?: PickMarks | null;
  onPick?: (key: string, range: boolean) => void;
  /** From `md`: one cell per tile, no wide note tiles (DSA-75). */
  flat?: boolean;
}) {
  return (
    <div
      data-slot="cellar-grid"
      data-view={view}
      className="flex flex-col gap-6"
    >
      {sections.map((section) => (
        <section
          key={section.key}
          id={sectionId(section.key)}
          aria-label={section.title}
          data-slot="cellar-section"
          className="flex scroll-mt-40 md:scroll-mt-4 md:group-data-picking/shelf:scroll-mt-24 flex-col gap-3"
        >
          {section.title !== undefined && (
            <SectionHead section={section} onJump={onJump} />
          )}
          {view === "tiles" ? (
            <div className={LIST_GRID_CLASS}>
              {section.bottles.map((bottle) => (
                <ListTile
                  key={bottle.key}
                  bottle={
                    isGroup(section) && bottle.note !== null
                      ? { ...bottle, note: null }
                      : bottle
                  }
                  onPeek={onPeek}
                  onOpen={onOpen}
                  selected={selectedKey === bottle.key ? selectedBy : null}
                  picked={
                    picked === null
                      ? undefined
                      : (picked.get(bottle.key) ?? false)
                  }
                  flat={flat}
                  onPick={onPick}
                />
              ))}
            </div>
          ) : (
            <div className="flex flex-col divide-y divide-rule overflow-hidden rounded-md bg-card">
              {section.bottles.map((bottle) => (
                <ListRow
                  key={bottle.key}
                  bottle={bottle}
                  onPeek={onPeek}
                  onOpen={onOpen}
                  selected={selectedKey === bottle.key ? selectedBy : null}
                  picked={
                    picked === null
                      ? undefined
                      : (picked.get(bottle.key) ?? false)
                  }
                  onPick={onPick}
                />
              ))}
            </div>
          )}
        </section>
      ))}
    </div>
  );
}

/** A maker or style group (not A to Z, not Similar). */
const isGroup = (section: ListSection): boolean => section.key.startsWith("g:");

/** The board's `.gjmp` glyph: a chevron up over a chevron down. */
function UpDownGlyph() {
  return (
    <svg
      aria-hidden
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.75}
      strokeLinecap="round"
      strokeLinejoin="round"
      className="size-5"
    >
      <path d="M8 9.5l4-4 4 4M8 14.5l4 4 4-4" />
    </svg>
  );
}

/**
 * A section's head: the title in the page's one section style (VA-6), its
 * count, your average; a maker's is a link to the maker's page with a
 * chevron, then the jump control at the end (F-129).
 */
function SectionHead({
  section,
  onJump,
}: {
  section: ListSection;
  onJump?: () => void;
}) {
  const words = (
    <>
      <span className={cn(CELLARS_SECTION_HEAD, "truncate")}>
        {section.title}
      </span>
      <span className="t-cap tabular text-ink-3">{section.count}</span>
      {section.average !== null && (
        <span className="t-cap tabular inline-flex items-center gap-1 text-ink-2">
          <StarGlyph fraction={1} fillClass="text-gold" className="size-4" />
          <span className="sr-only">your average</span>
          {formatAverage(section.average)}
        </span>
      )}
    </>
  );
  return (
    <h2
      data-slot="cellar-section-header"
      className="m-0 flex min-h-11 items-center gap-1"
    >
      {section.href !== undefined ? (
        <Link
          href={section.href}
          underline="none"
          data-slot="cellar-section-door"
          className="flex min-h-11 min-w-0 items-center gap-2 rounded-md outline-none focus-visible:outline-2 focus-visible:outline-solid focus-visible:outline-act-ink"
        >
          {words}
          <ChevronRight aria-hidden className="size-5 shrink-0 text-ink-3" />
        </Link>
      ) : (
        <span className="flex min-w-0 items-center gap-2">{words}</span>
      )}
      {section.href !== undefined && onJump !== undefined && (
        <button
          type="button"
          aria-label="Jump to a maker"
          data-slot="cellar-section-jump"
          onClick={onJump}
          className="ml-auto flex size-11 shrink-0 items-center justify-center rounded-md text-ink-2 outline-none focus-visible:outline-2 focus-visible:outline-solid focus-visible:outline-act-ink"
        >
          <UpDownGlyph />
        </button>
      )}
    </h2>
  );
}

/**
 * A search that found nothing (CEL-36, ADD-86; the §4 frame): a 48 glyph in
 * a 96 disc, "No bottle matches “…”", and the ways on. On your own shelf a
 * solid "Add it" leads (creating is solid) with the hint; "Clear search" is
 * the ghost beside it, or outlined where it is the only way on.
 */
export function NoMatch({
  title,
  description,
  addTo,
  name,
  action,
  onAction,
  className,
}: {
  title: string;
  description?: string;
  /** Your own shelf: the cellar "Add it" adds to. */
  addTo?: string;
  /** What was searched for: "Add it" opens Type it with it filled in. */
  name?: string;
  action: string;
  onAction: () => void;
  className?: string;
}) {
  return (
    <div data-slot="cellar-no-match" className={className}>
      <EmptyState
        illustration={<GlyphDisc glyph={NoResults} />}
        title={title}
        description={description}
        action={
          <div className="flex flex-wrap items-center justify-center gap-2">
            {addTo !== undefined && (
              <Button asChild>
                <AddHereLink cellarId={addTo} name={name}>
                  <Add aria-hidden className="size-5" />
                  Add it
                </AddHereLink>
              </Button>
            )}
            <Button
              variant={addTo === undefined ? "outline" : "ghost"}
              onClick={onAction}
            >
              {action}
            </Button>
          </div>
        }
        className="py-12"
      />
    </div>
  );
}

/** The §4 frame's glyph: 48 px in a 96 px disc (L3-17). */
export function GlyphDisc({ glyph: Glyph }: { glyph: AppIcon }) {
  return (
    <span className="flex size-24 items-center justify-center rounded-full bg-raised">
      <Glyph aria-hidden className="size-12 text-glyph" />
    </span>
  );
}
