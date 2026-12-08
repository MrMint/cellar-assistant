"use client";

import { EmptyState } from "@/components/app/EmptyState";
import { Add, type AppIcon, NoResults } from "@/components/app/icons";
import { Link } from "@/components/app/Link";
import { StarGlyph } from "@/components/app/parts/Stars";
import { Button } from "@/components/ui/button";
import { ListRow, ListTile, type TileSelect } from "./ListTile";
import { LIST_GRID_CLASS } from "./list-grid";
import { formatAverage, type ListSection } from "./model";

export type ListView = "tiles" | "rows";

/** A section's element id, for jumping between makers. */
export const sectionId = (key: string): string =>
  `cellar-section-${encodeURIComponent(key)}`;

/**
 * The arranged list: each section's header (combined-13: the maker, its
 * count, the owner's average with one gold star), then its tiles or rows.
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
            <h2
              data-slot="cellar-section-header"
              className="m-0 flex min-h-11 items-center gap-2"
            >
              <span className="t-title truncate text-ink">{section.title}</span>
              <span className="t-cap tabular text-ink-3">{section.count}</span>
              {section.average !== null && (
                <span className="t-cap tabular inline-flex items-center gap-1 text-ink-2">
                  <StarGlyph
                    fraction={1}
                    fillClass="text-gold"
                    className="size-4"
                  />
                  <span className="sr-only">your average</span>
                  {formatAverage(section.average)}
                </span>
              )}
            </h2>
          )}
          {view === "tiles" ? (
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
            <div className="flex flex-col divide-y divide-rule overflow-hidden rounded-md border border-edge bg-card">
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
