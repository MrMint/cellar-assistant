"use client";

import { useState } from "react";
import { EmptyState } from "@/components/app/EmptyState";
import {
  Add,
  type AppIcon,
  ChevronDown,
  ChevronRight,
  NoResults,
} from "@/components/app/icons";
import { Link } from "@/components/app/Link";
import { StarGlyph } from "@/components/app/parts/Stars";
import { Button } from "@/components/ui/button";
import { feedback } from "@/lib/feedback";
import { cn } from "@/lib/utils";
import { ListRow, ListTile, type TileSelect } from "./ListTile";
import { LIST_GRID_CLASS } from "./list-grid";
import { formatAverage, type ListSection } from "./model";

export type ListView = "tiles" | "rows";

/** A section's element id, for jumping between makers. */
export const sectionId = (key: string): string =>
  `cellar-section-${encodeURIComponent(key)}`;

/**
 * The arranged list: each section's header (combined-13: the maker, its
 * count, the owner's average with one gold star; Others draws none,
 * CEL-30), then its tiles or rows. A maker's head is a door to the maker's
 * page with a chevron, and a toggle folds the group (CEL-28).
 */
export function ListBody({
  sections,
  view,
  onPeek,
  onOpen,
  selectedKey,
  selectedBy,
}: {
  sections: readonly ListSection[];
  view: ListView;
  onPeek: (key: string) => void;
  onOpen?: (key: string) => void;
  selectedKey: string | null;
  selectedBy: TileSelect;
}) {
  const [folded, setFolded] = useState<ReadonlySet<string>>(() => new Set());
  const fold = (key: string) => {
    feedback("tick");
    setFolded((current) => {
      const next = new Set(current);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  };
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
          className="flex scroll-mt-40 flex-col gap-3"
        >
          {section.title !== undefined && (
            <SectionHead
              section={section}
              folded={folded.has(section.key)}
              onFold={() => fold(section.key)}
            />
          )}
          {folded.has(section.key) ? null : view === "tiles" ? (
            <div className={LIST_GRID_CLASS}>
              {section.bottles.map((bottle) => (
                <ListTile
                  key={bottle.key}
                  bottle={bottle}
                  onPeek={onPeek}
                  onOpen={onOpen}
                  selected={selectedKey === bottle.key ? selectedBy : null}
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
                />
              ))}
            </div>
          )}
        </section>
      ))}
    </div>
  );
}

/**
 * A section's head: the title in the board's head style (20/24 at 300), its
 * count, your average; a maker's is a link to the maker's page with a
 * chevron; the fold toggle at the end.
 */
function SectionHead({
  section,
  folded,
  onFold,
}: {
  section: ListSection;
  folded: boolean;
  onFold: () => void;
}) {
  const words = (
    <>
      <span className="truncate font-light text-ink text-xl leading-6">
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
          className="flex min-h-11 min-w-0 items-center gap-2 rounded-md outline-none focus-visible:outline-2 focus-visible:outline-act-ink"
        >
          {words}
          <ChevronRight aria-hidden className="size-5 shrink-0 text-ink-3" />
        </Link>
      ) : (
        <span className="flex min-w-0 items-center gap-2">{words}</span>
      )}
      {section.key.startsWith("g:") && (
        <button
          type="button"
          aria-expanded={!folded}
          aria-label={`${folded ? "Show" : "Hide"} ${section.title}`}
          onClick={onFold}
          className="ml-auto flex size-11 shrink-0 items-center justify-center rounded-md text-ink-2 outline-none focus-visible:outline-2 focus-visible:outline-act-ink"
        >
          <ChevronDown
            aria-hidden
            className={cn(
              "size-5 transition-transform duration-(--ca-dur-micro) ease-standard",
              folded && "-rotate-90",
            )}
          />
        </button>
      )}
    </h2>
  );
}

/**
 * A search that found nothing (CEL-36, ADD-86; the §4 frame): a 48 glyph in
 * a 96 disc, "No item matches “…”", and the ways on. On your own shelf a
 * solid "Add it" leads (creating is solid) with the hint; "Clear search" is
 * the ghost beside it.
 */
export function NoMatch({
  title,
  description,
  addHref,
  action,
  onAction,
  className,
}: {
  title: string;
  description?: string;
  /** Your own shelf: where "Add it" goes. */
  addHref?: string;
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
            {addHref !== undefined && (
              <Button asChild>
                <Link href={addHref} underline="none">
                  <Add aria-hidden className="size-5" />
                  Add it
                </Link>
              </Button>
            )}
            <Button variant="ghost" onClick={onAction}>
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
