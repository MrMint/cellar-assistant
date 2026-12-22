"use client";

import Image from "next/image";
import { useCallback, useEffect, useMemo, useState } from "react";
import { Add, ChevronRight, Place, WantToTry } from "@/components/app/icons";
import { Link } from "@/components/app/Link";
import { InsetSection, ListRow, Page } from "@/components/app/Page";
import {
  type CountCell,
  CountFilters,
} from "@/components/app/parts/CountStrip";
import { TumblerGlyph } from "@/components/app/parts/glyphs";
import { itemTypeTokens } from "@/components/app/TypeChip";
import { ApiError } from "@/components/cellar-api/ApiError";
import { PinnedEmpty, PinnedHeader } from "@/components/favorites/pinned";
import {
  counted,
  kindCells,
  type PinnedRowModel,
} from "@/components/favorites/pinned-rows";
import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/ui/spinner";
import { failureFromTransport } from "@/lib/api/result";
import { feedback } from "@/lib/feedback";
import type { Page as ListPage } from "@/lib/paging/paged-connection";
import { usePagedConnection } from "@/lib/paging/use-paged-connection";
import { getNextPlaceholder } from "@/utilities";
import {
  ADD_WANTED_HREF,
  filterOfRow,
  type WantToTryFilter,
  type WantToTryRow,
  wantToTryPage,
  wantToTryVariables,
} from "./adapter";
import { WantToTryListQuery } from "./queries";
import { useWantToTry } from "./useWantToTry";

type WantToTryListProps = {
  /** The server's first page of the whole list. */
  initialPage: ListPage<WantToTryRow>;
  /** `?kind=places|recipes` (an old link) opens on that cell. */
  initialFilter: WantToTryFilter;
};

type Cell = Exclude<WantToTryFilter, null>;

/** A saved thing → a row (pin-want): its photo, or a neutral glyph well. */
export const wantPinnedRow = (row: WantToTryRow): PinnedRowModel => ({
  key: row.key,
  href: row.href,
  name: row.title,
  meta: row.description,
  photoUrl: row.imageUrl,
  photoPlaceholder: row.imagePlaceholder,
  glyph:
    row.itemType !== null
      ? itemTypeTokens[row.itemType].glyph
      : row.target.kind === "PLACE"
        ? Place
        : TumblerGlyph,
});

/**
 * The strip's cells (pin-want): a cell per drink kind saved, in the boards'
 * kind order, then Place and Recipe; kinds with none are hidden.
 */
export const wantToTryCells = (
  rows: readonly WantToTryRow[],
): CountCell<Cell>[] => {
  const counts = new Map<Cell, number>();
  for (const row of rows) {
    const cell = filterOfRow(row);
    counts.set(cell, (counts.get(cell) ?? 0) + 1);
  }
  return [
    ...kindCells((kind) => counts.get(kind) ?? 0),
    { value: "PLACE", label: "Place", count: counts.get("PLACE") ?? 0 },
    { value: "RECIPE", label: "Recipe", count: counts.get("RECIPE") ?? 0 },
  ];
};

/** The row's 40 thumb well: its photo, or the kind's glyph (pin-want). */
function Thumb({ row }: { row: PinnedRowModel }) {
  return (
    <span
      data-slot="pinned-thumb"
      className="relative flex size-10 shrink-0 items-center justify-center overflow-hidden rounded-sm bg-raised"
    >
      {row.photoUrl === null ? (
        <row.glyph aria-hidden className="size-5 text-glyph" />
      ) : (
        <Image
          src={row.photoUrl}
          alt=""
          fill
          sizes="40px"
          placeholder={getNextPlaceholder(row.photoPlaceholder ?? null)}
          className="object-cover"
        />
      )}
    </span>
  );
}

/**
 * F-8 (FR-1, WALK-B-4): a saved thing's row: the pin-want row (it opens the
 * item, place or recipe), with `Remove` at its end. Removing is reversible,
 * so it never asks: the row goes once the server has it, and the toast's
 * Undo (`useWantToTry`) saves it back, and the row with it.
 */
function WantRow({
  row,
  onChange,
}: {
  row: WantToTryRow;
  onChange: (key: string, saved: boolean) => void;
}) {
  const model = wantPinnedRow(row);
  const { pending, toggle } = useWantToTry({
    target: row.target,
    initial: true,
    name: row.title,
    onChange: (saved) => onChange(row.key, saved),
  });
  return (
    <ListRow
      data-slot="pinned-row"
      data-key={row.key}
      leading={<Thumb row={model} />}
      title={
        <Link
          href={model.href}
          overlay
          underline="none"
          onClick={() => feedback("tick")}
          className="text-ink outline-none"
        >
          {model.name}
        </Link>
      }
      description={<span className="truncate">{model.meta}</span>}
      trailing={
        <Button
          variant="outline"
          size="sm"
          aria-label={`Remove ${row.title} from Want to try`}
          aria-busy={pending || undefined}
          onClick={() => {
            if (pending) return;
            void toggle();
          }}
        >
          {pending ? <Spinner aria-hidden className="size-4" /> : null}
          Remove
        </Button>
      }
    />
  );
}

/**
 * `/want-to-try` — Lists › Want to try (Social-Lists `pin-want`, D12, A133):
 * Back, the title with "n saved", Cellars-Shelves' type strip (All, a cell
 * per drink kind saved, Place, Recipe) that filters in place, and one flat
 * inset list, newest first. A row is the thumb well, the name, its meta
 * ("Beer · Maker", "Izakaya · Madison", "Recipe · 4 min") and `Remove`
 * (F-8, FR-1: with Undo), and opens the item, place or recipe page.
 *
 * The strip counts what it filters, so the page reads the whole list: the
 * server's first page, then the rest, a page at a time, as soon as it mounts.
 */
export function WantToTryList({
  initialPage,
  initialFilter,
}: WantToTryListProps) {
  const [filter, setFilter] = useState<WantToTryFilter>(initialFilter);

  const list = usePagedConnection({
    query: WantToTryListQuery,
    variables: (_args: "all", after) => wantToTryVariables(after),
    select: (data) => {
      const connection = data?.me?.wantToTry;
      return connection === undefined
        ? {
            ok: false,
            error: failureFromTransport({
              message: "Your session has ended. Sign in again to see more.",
            }),
          }
        : { ok: true, data: wantToTryPage(connection) };
    },
    initial: initialPage,
    followInitial: true,
    initialArgs: "all",
  });

  // Read the rest of the list, so the strip's counts and filter are whole.
  const { canLoadMore, status, failure, loadMore } = list;
  useEffect(() => {
    if (canLoadMore && status === "idle" && failure === null) void loadMore();
  }, [canLoadMore, status, failure, loadMore]);

  // F-8: rows removed here (until an Undo saves them back), and whether you
  // have left the page since.
  const [removed, setRemoved] = useState<ReadonlyMap<string, boolean>>(
    new Map(),
  );
  // A newer page is the server's word on what is saved, once the rows are that
  // page's (R-27: until the later pages are read again, the older rows are
  // still on screen). While you are here, though, a page that still has a
  // removed row was read before its write (R-51: every Remove re-reads the
  // pages, and a second one may be on its way), so the row stays away. Once
  // you have left, it may have been saved again elsewhere, and shows.
  const { firstPage } = list;
  const [seed, setSeed] = useState(firstPage);
  if (seed !== firstPage) {
    setSeed(firstPage);
    setRemoved(
      (current) =>
        new Map(
          [...current].filter(
            ([key, left]) => !left && list.rows.some((row) => row.key === key),
          ),
        ),
    );
  }
  // The page stays mounted, hidden, behind the next one: this runs on leaving.
  useEffect(
    () => () =>
      setRemoved(
        (current) => new Map([...current].map(([key]) => [key, true])),
      ),
    [],
  );
  const onRowChange = useCallback((key: string, saved: boolean) => {
    setRemoved((current) => {
      const next = new Map(current);
      if (saved) next.delete(key);
      else next.set(key, false);
      return next;
    });
  }, []);
  const kept = useMemo(
    () => list.rows.filter((row) => !removed.has(row.key)),
    [list.rows, removed],
  );
  const cells = useMemo(() => wantToTryCells(kept), [kept]);
  const shownFilter =
    filter !== null && cells.some((c) => c.value === filter && c.count > 0)
      ? filter
      : null;
  const rows = useMemo(
    () =>
      kept.filter(
        (row) => shownFilter === null || filterOfRow(row) === shownFilter,
      ),
    [kept, shownFilter],
  );
  const total = Math.max(
    0,
    (list.totalCount ?? list.rows.length) - (list.rows.length - kept.length),
  );
  const empty = kept.length === 0 && !canLoadMore && failure === null;

  return (
    <Page className="gap-4">
      <PinnedHeader
        title="Want to try"
        count={empty ? null : counted(total, "saved", "saved")}
      />
      {/* H-47: a drink the catalog doesn't hold yet. */}
      <Button asChild variant="outline" className="self-start">
        <Link href={ADD_WANTED_HREF} underline="none">
          <Add aria-hidden />
          Add a drink
        </Link>
      </Button>
      {empty ? (
        <PinnedEmpty
          glyph={WantToTry}
          title="Nothing to try yet"
          description="Save drinks, places and recipes you want to try, and find them here."
          action={
            <Button asChild variant="outline" className="text-act-ink">
              <Link href="/search" underline="none">
                Find something to try
                <ChevronRight aria-hidden className="size-4" />
              </Link>
            </Button>
          }
        />
      ) : (
        <>
          <CountFilters<Cell>
            aria-label="Kinds"
            all={{ label: "All", count: kept.length }}
            cells={cells}
            value={shownFilter}
            onValueChange={setFilter}
          />
          {failure !== null && <ApiError error={failure} title="Want to try" />}
          {rows.length > 0 && (
            <section
              aria-label="Want to try"
              data-slot="pinned-list"
              className="flex flex-col gap-2"
            >
              <InsetSection>
                {rows.map((row) => (
                  <WantRow key={row.key} row={row} onChange={onRowChange} />
                ))}
              </InsetSection>
            </section>
          )}
          {failure !== null && canLoadMore && (
            <Button
              variant="outline"
              className="self-center"
              onClick={() => void loadMore()}
            >
              Try again
            </Button>
          )}
        </>
      )}
    </Page>
  );
}
