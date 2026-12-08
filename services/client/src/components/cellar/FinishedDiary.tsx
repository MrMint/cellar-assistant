"use client";

import { type ReactNode, useEffect, useRef } from "react";
import { ChevronRight } from "@/components/app/icons";
import { Link } from "@/components/app/Link";
import { formatKitScore, StarGlyph } from "@/components/app/parts/Stars";
import { ShowMore } from "@/components/app/ShowMore";
import { ApiError } from "@/components/cellar-api/ApiError";
import { unwrapResult } from "@/lib/api/result";
import { toPage } from "@/lib/paging/paged-connection";
import { usePagedConnection } from "@/lib/paging/use-paged-connection";
import { cellarBottleHref, type DiaryEntry, diaryEntry } from "./adapter";
import { BottleThumb } from "./BottleThumb";
import { CellarItemsEmpty } from "./CellarItemsEmpty";
import { type CellarItemsArgs, cellarDiaryVariables } from "./cellarItemsQuery";
import { diaryMonths, finishedLine, logLine } from "./diary";
import { GetCellarDiaryQuery } from "./fragments";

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
  const args: DiaryArgs = { search, types };
  const list = usePagedConnection({
    query: GetCellarDiaryQuery,
    variables: (current: DiaryArgs, after) =>
      cellarDiaryVariables(cellarId, current, after),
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
    initial: {
      rows: initialEntries,
      endCursor: initialCursor,
      hasNextPage: initialHasNextPage,
      totalCount,
    },
    initialArgs: args,
  });

  // A new server page (a search, a filter, a pour elsewhere) replaces the
  // list rather than appending to a stale one.
  const prevInitial = useRef(initialEntries);
  const { replace } = list;
  useEffect(() => {
    if (prevInitial.current === initialEntries) return;
    prevInitial.current = initialEntries;
    replace({
      rows: initialEntries,
      endCursor: initialCursor,
      hasNextPage: initialHasNextPage,
      totalCount,
    });
  }, [initialEntries, initialCursor, initialHasNextPage, totalCount, replace]);

  const entries = list.rows;
  if (entries.length === 0) {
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
            />
          ))}
        </DiaryMonth>
      ))}

      {list.failure !== null && <ApiError error={list.failure} />}
      {list.hasNextPage && (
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
 * log and note under it; a chevron at the end.
 */
export function DiaryRow({
  cellarId,
  entry,
  timeZone,
}: {
  cellarId: string;
  entry: DiaryRowEntry;
  timeZone: string;
}) {
  const { cell, log } = entry;
  const { item } = cell;
  const yourLog = logLine(log);
  const note = log?.lastNote ?? null;
  const score = item.myScore ?? null;
  const meta = [item.vintage, finishedLine(entry, timeZone)]
    .filter(Boolean)
    .join(" · ");
  return (
    <div
      data-slot="diary-entry"
      className="relative flex min-h-[60px] items-center gap-3 py-2 pr-1 pl-3 has-[a[data-slot=link]:active]:bg-raised [@media(hover:hover)]:hover:bg-raised"
    >
      <BottleThumb cell={cell} className="w-10" />
      <div className="flex min-w-0 flex-1 flex-col gap-0.5">
        <Link
          overlay
          underline="none"
          href={cellarBottleHref(cellarId, cell)}
          className="t-head truncate text-ink outline-none"
        >
          {item.name}
        </Link>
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
        {yourLog !== null && <p className="t-cap m-0 text-ink-2">{yourLog}</p>}
        {note !== null && (
          <p className="t-body m-0 line-clamp-2 text-ink-2 italic">“{note}”</p>
        )}
      </div>
      <ChevronRight aria-hidden className="size-5 shrink-0 text-ink-3" />
    </div>
  );
}
