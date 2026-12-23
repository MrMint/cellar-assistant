"use client";

import { type ReactNode, useMemo } from "react";
import { type OperationResult, useClient } from "urql";
import { ChevronRight } from "@/components/app/icons";
import { Link } from "@/components/app/Link";
import { formatKitScore, StarGlyph } from "@/components/app/parts/Stars";
import { ShowMore } from "@/components/app/ShowMore";
import { ApiError } from "@/components/cellar-api/ApiError";
import type { ResultOf } from "@/lib/api/graphql";
import { unwrapResult } from "@/lib/api/result";
import { toPage } from "@/lib/paging/paged-connection";
import { usePagedConnection } from "@/lib/paging/use-paged-connection";
import { cn } from "@/lib/utils";
import { cellarBottleHref, type DiaryEntry, diaryEntry } from "./adapter";
import { BottleThumb } from "./BottleThumb";
import { CellarItemsEmpty } from "./CellarItemsEmpty";
import { type CellarItemsArgs, cellarDiaryVariables } from "./cellarItemsQuery";
import { diaryMonths, finishedLine, logLine } from "./diary";
import { GetCellarDiaryQuery } from "./fragments";
import { RowCheckbox, tileId } from "./list/ListTile";
import { useDiaryPicks } from "./list/pick-context";
import { diaryTile, type PickMark, type PickTile } from "./list/picks";

type DiaryArgs = Pick<CellarItemsArgs, "search" | "types">;

/**
 * The status segment's **Finished**, as a diary (X04): the bottles you got
 * to the bottom of, by the month you finished them, latest first — each with
 * when it was finished, how long it lasted once open, what you logged from it
 * (your own logs only) and your rating.
 *
 * Not the grid: a finished bottle is a memory, read as a list of dates and
 * notes, not shopped as a wall of labels. Pages with "Show more" (no
 * virtualiser — a diary is read, not flicked through by the hundred).
 */
export function FinishedDiary({
  cellarId,
  search,
  types,
  timeZone,
  canAdd,
  initialEntries,
  initialCursor,
  initialHasNextPage,
  totalCount,
}: {
  cellarId: string;
  search: string;
  types: CellarItemsArgs["types"];
  /** The zone the server cut months in, so hydration prints the same. */
  timeZone: string;
  canAdd: boolean;
  initialEntries: DiaryEntry[];
  initialCursor: string | null;
  initialHasNextPage: boolean;
  totalCount: number | null;
}) {
  // A refresh hands the same filter in as a new object; the key tells them apart.
  const filterKey = JSON.stringify({ search, types } satisfies DiaryArgs);
  // A new server page (a pour or a heart elsewhere) keeps the pages Show more
  // loaded (R-28); one for another search or filter replaces the list.
  const initial = useMemo(
    () => ({
      rows: initialEntries,
      endCursor: initialCursor,
      hasNextPage: initialHasNextPage,
      totalCount,
    }),
    [initialEntries, initialCursor, initialHasNextPage, totalCount],
  );
  const list = usePagedConnection({
    query: GetCellarDiaryQuery,
    variables: (key: string, after) =>
      cellarDiaryVariables(cellarId, JSON.parse(key) as DiaryArgs, after),
    select: (data) => {
      const cellar = unwrapResult(data?.cellar, "Cellar");
      return cellar.ok
        ? {
            ok: true,
            data: toPage(cellar.data.itemGroups, (edge) =>
              diaryEntry(edge.node),
            ),
          }
        : cellar;
    },
    initial,
    followInitial: true,
    initialArgs: filterKey,
  });

  const rows = list.rows;
  const total = list.totalCount ?? totalCount ?? rows.length;
  const client = useClient();
  // Select all takes every finished bottle, so it reads what isn't drawn yet.
  const diary = useMemo(
    () => ({
      tiles: rows.map((entry) => diaryTile(entry.cell, cellarId)),
      total,
      // With the rows and the total: a newer one counts once they are its own.
      page: list.firstPage,
      readAll: async (): Promise<PickTile[]> => {
        const args = JSON.parse(filterKey) as DiaryArgs;
        const all: PickTile[] = [];
        let after: string | null = null;
        for (;;) {
          const read: OperationResult<ResultOf<typeof GetCellarDiaryQuery>> =
            await client
              .query(
                GetCellarDiaryQuery,
                cellarDiaryVariables(cellarId, args, after),
                { requestPolicy: "network-only" },
              )
              .toPromise();
          const cellar = unwrapResult(read.data?.cellar, "Cellar");
          if (!cellar.ok) throw new Error("The diary could not be read");
          const { edges, pageInfo } = cellar.data.itemGroups;
          for (const edge of edges)
            all.push(diaryTile(diaryEntry(edge.node).cell, cellarId));
          if (!pageInfo.hasNextPage || pageInfo.endCursor == null) return all;
          after = pageInfo.endCursor;
        }
      },
    }),
    [rows, total, list.firstPage, client, cellarId, filterKey],
  );
  const picks = useDiaryPicks(diary);
  const entries =
    picks === null
      ? rows
      : rows.filter((_, i) => {
          const tile = diary.tiles[i];
          return tile !== undefined && picks.shows(tile);
        });
  if (rows.length === 0) {
    if (list.failure !== null) return <ApiError error={list.failure} />;
    return (
      <CellarItemsEmpty
        cellarId={cellarId}
        canAdd={canAdd}
        search={search}
        types={types}
        status="finished"
      />
    );
  }

  const months = diaryMonths(
    entries.map((entry) => ({
      ...entry,
      id: entry.cell.item.id,
      emptyAt: entry.cell.bottle.emptyAt,
      openAt: entry.cell.bottle.openAt,
    })),
    timeZone,
  );

  return (
    <div data-slot="finished-diary" className="flex flex-col gap-5">
      {months.map((month) => (
        <DiaryMonth key={month.key} label={month.label}>
          {month.entries.map((entry) => (
            <DiaryRow
              key={entry.id}
              cellarId={cellarId}
              entry={entry}
              timeZone={timeZone}
              mark={picks?.markOf(entry.id)}
              onPick={picks?.onPick}
            />
          ))}
        </DiaryMonth>
      ))}

      {list.failure !== null && <ApiError error={list.failure} />}
      {list.hasMore && (
        <ShowMore
          pending={list.status === "loadingMore"}
          onClick={() => void list.loadMore()}
        />
      )}
    </div>
  );
}

/**
 * A month of the diary: the month in the overline, then its rows in one
 * tonal panel parted by hairlines, no outline (Cellars-Shelves `finished`,
 * CEL-34: the shared row panel, as the shelf's rows view draws it).
 */
function DiaryMonth({
  label,
  children,
}: {
  label: string;
  children: ReactNode;
}) {
  return (
    <section data-slot="diary-month" className="flex flex-col gap-2">
      <h2 className="t-cap m-0 px-1 text-ink-2">{label}</h2>
      <div className="flex flex-col divide-y divide-rule overflow-hidden rounded-lg bg-card">
        {children}
      </div>
    </section>
  );
}

export type DiaryRowEntry = DiaryEntry & {
  id: string;
  emptyAt: string | null;
  openAt: string | null;
};

/**
 * One finished bottle as the shared row (CEL-34, RA-17): the thumb, the name
 * alone (CEL-32: the year goes in the meta, never in the name), the meta led
 * by your rating ("4.5 ★"), then the year and when it was finished; your
 * log and note under it; a chevron at the end, or while selecting its box
 * (Select-phone `finished-view`), and then the whole row ticks it.
 */
export function DiaryRow({
  cellarId,
  where,
  entry,
  timeZone,
  mark,
  onPick,
}: {
  cellarId: string;
  /** All bottles: the cellar it was in. */
  where?: string;
  entry: DiaryRowEntry;
  timeZone: string;
  /** Its box while selecting; undefined draws none. */
  mark?: PickMark;
  onPick?: (key: string, range: boolean) => void;
}) {
  const { cell, log } = entry;
  const { item } = cell;
  const yourLog = logLine(log);
  const note = log?.lastNote ?? null;
  const score = item.myScore ?? null;
  const meta = [item.vintage, finishedLine(entry, timeZone)]
    .filter(Boolean)
    .join(" · ");
  const picking = mark !== undefined && onPick !== undefined;
  return (
    <div
      id={tileId(entry.id)}
      data-slot="diary-entry"
      data-picked={mark ? "" : undefined}
      className={cn(
        "relative flex min-h-[60px] items-center gap-3 py-2 pr-1 pl-3 has-[a[data-slot=link]:active]:bg-raised [@media(hover:hover)]:hover:bg-raised",
        picking && "pr-12",
        mark && "bg-sel [@media(hover:hover)]:hover:bg-sel",
      )}
    >
      <BottleThumb cell={cell} className="w-10" />
      <div className="flex min-w-0 flex-1 flex-col gap-0.5">
        {picking ? (
          <span className="t-head truncate text-ink">{item.name}</span>
        ) : (
          <Link
            overlay
            underline="none"
            href={cellarBottleHref(cellarId, cell)}
            className="t-head truncate text-ink outline-none"
          >
            {item.name}
          </Link>
        )}
        <span
          data-slot="diary-meta"
          className="t-cap flex min-w-0 items-center gap-2 text-ink-2"
        >
          {score !== null && (
            <span
              data-slot="diary-rating"
              className="inline-flex shrink-0 items-center gap-0.5 text-ink"
            >
              <span className="tabular">{formatKitScore(score)}</span>
              <StarGlyph
                fraction={1}
                fillClass="text-gold"
                className="size-3.5"
              />
              <span className="sr-only">your rating</span>
            </span>
          )}
          <span className="truncate">{meta}</span>
        </span>
        {where !== undefined && (
          <span className="t-cap truncate text-ink-2">
            {[where, item.plate?.producer].filter(Boolean).join(" · ")}
          </span>
        )}
        {yourLog !== null && <p className="t-cap m-0 text-ink-2">{yourLog}</p>}
        {note !== null && (
          <p className="t-body m-0 line-clamp-2 text-ink-2 italic">“{note}”</p>
        )}
      </div>
      {picking ? (
        <RowCheckbox
          name={`Select ${item.name}${where === undefined ? "" : ` in ${where}`}, ${finishedLine(entry, timeZone)}`}
          mark={mark}
          onToggle={(range) => onPick(entry.id, range)}
        />
      ) : (
        <ChevronRight aria-hidden className="size-5 shrink-0 text-ink-3" />
      )}
    </div>
  );
}
