"use client";

import { useEffect, useMemo, useState } from "react";
import { Place, WantToTry } from "@/components/app/icons";
import { Page } from "@/components/app/Page";
import {
  type CountCell,
  CountFilters,
} from "@/components/app/parts/CountStrip";
import { TumblerGlyph } from "@/components/app/parts/glyphs";
import { itemTypeTokens } from "@/components/app/TypeChip";
import { ApiError } from "@/components/cellar-api/ApiError";
import {
  PinnedEmpty,
  PinnedHeader,
  PinnedList,
} from "@/components/favorites/pinned";
import {
  counted,
  kindCells,
  type PinnedRowModel,
} from "@/components/favorites/pinned-rows";
import { Button } from "@/components/ui/button";
import { failureFromTransport } from "@/lib/api/result";
import type { Page as ListPage } from "@/lib/paging/paged-connection";
import { usePagedConnection } from "@/lib/paging/use-paged-connection";
import {
  filterOfRow,
  type WantToTryFilter,
  type WantToTryRow,
  wantToTryPage,
  wantToTryVariables,
} from "./adapter";
import { WantToTryListQuery } from "./queries";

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

/**
 * `/want-to-try` — Lists › Want to try (Social-Lists `pin-want`, D12, A133):
 * Back, the title with "n saved", Cellars-Shelves' type strip (All, a cell
 * per drink kind saved, Place, Recipe) that filters in place, and one flat
 * inset list, newest first. A row is the thumb well, the name, its meta
 * ("Beer · Maker", "Izakaya · Madison", "Recipe · 4 min") and a chevron, and
 * opens the item, place or recipe page, where Want to try is taken off.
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
    initialArgs: "all",
  });

  // Read the rest of the list, so the strip's counts and filter are whole.
  const { canLoadMore, status, failure, loadMore } = list;
  useEffect(() => {
    if (canLoadMore && status === "idle" && failure === null) void loadMore();
  }, [canLoadMore, status, failure, loadMore]);

  const cells = useMemo(() => wantToTryCells(list.rows), [list.rows]);
  const shownFilter =
    filter !== null && cells.some((c) => c.value === filter && c.count > 0)
      ? filter
      : null;
  const rows = useMemo(
    () =>
      list.rows
        .filter(
          (row) => shownFilter === null || filterOfRow(row) === shownFilter,
        )
        .map(wantPinnedRow),
    [list.rows, shownFilter],
  );
  const total = list.totalCount ?? list.rows.length;
  const empty = list.rows.length === 0 && !canLoadMore && failure === null;

  return (
    <Page className="gap-4">
      <PinnedHeader
        title="Want to try"
        count={empty ? null : counted(total, "saved", "saved")}
      />
      {empty ? (
        <PinnedEmpty
          glyph={WantToTry}
          title="Nothing to try yet"
          description="Save drinks, places and recipes you want to try, and find them here."
        />
      ) : (
        <>
          <CountFilters<Cell>
            aria-label="Kinds"
            all={{ label: "All", count: list.rows.length }}
            cells={cells}
            value={shownFilter}
            onValueChange={setFilter}
          />
          {failure !== null && <ApiError error={failure} title="Want to try" />}
          {rows.length > 0 && <PinnedList label="Want to try" rows={rows} />}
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
