import type { Metadata } from "next";
import { Suspense } from "react";
import { CellarItemsEmpty } from "@/components/cellar/CellarItemsEmpty";
import { CellarItemsGridSkeleton } from "@/components/cellar/CellarItemsGridSkeleton";
import { CellarSearchSummary } from "@/components/cellar/CellarSearchSummary";
import {
  type CellarStatus,
  parseCellarStatus,
  parseItemTypes,
} from "@/components/cellar/cellarItemsQuery";
import { AllDiary } from "@/components/cellar/list/AllDiary";
import { CellarList } from "@/components/cellar/list/CellarList";
import { AllEmpty } from "@/components/cellar/list/EmptyShelf";
import {
  loadAllBottles,
  loadAllCellars,
  loadAllCounts,
  loadAllFinished,
} from "@/components/cellar/list/load-all";
import { kindsHeld, listSortOf } from "@/components/cellar/list/model";
import type { ApiItemType } from "@/components/cellar-api/itemTypes";
import { getTimeZoneFromCookie } from "@/lib/time-zone/server";
import { itemsSearchParamsCache } from "../[cellarId]/items/searchParams";

export const metadata: Metadata = { title: "All bottles" };

/** Finished, over every cellar of yours: the diary, streamed. */
async function Finished({
  search,
  types,
}: {
  search: string;
  types: ApiItemType[];
}) {
  const [{ entries, bottleCount, meaning }, timeZone] = await Promise.all([
    loadAllFinished({ search, types }),
    getTimeZoneFromCookie(),
  ]);
  return (
    <>
      {search.trim() !== "" && (
        <CellarSearchSummary
          search={search.trim()}
          bottleCount={bottleCount}
          meaning={meaning}
        />
      )}
      {entries.length === 0 ? (
        // Its one action is an empty cellar's; under Finished it draws none.
        <CellarItemsEmpty
          cellarId=""
          canAdd={false}
          search={search}
          types={types}
          status="finished"
        />
      ) : (
        <AllDiary entries={entries} timeZone={timeZone ?? "UTC"} />
      )}
    </>
  );
}

/**
 * `/cellars/all` (All-bottles; P2): every bottle in every cellar you own or
 * co-own, as one cellar's list draws them (`CellarList`), each tile saying
 * which cellar it is in. The same reads, URL and keys as a cellar's own page;
 * a failed read is this route's `error.tsx`.
 */
export default async function AllBottlesPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const parsed = itemsSearchParamsCache.parse(await searchParams);
  const search = parsed.search;
  const status = parseCellarStatus(parsed.status);
  const finishedView = status === "finished";

  const [bottles, counts, { cellars, finished }] = await Promise.all([
    finishedView
      ? []
      : loadAllBottles({ search, status, sort: listSortOf(parsed.sort) }),
    loadAllCounts(),
    loadAllCellars(),
  ]);
  const held = counts.itemCounts.total;
  const statusCounts: Record<CellarStatus, number> = {
    "in-cellar": held,
    finished,
    all: held + finished,
  };
  const empty = held === 0 && finished === 0;

  return (
    <CellarList
      source={{ kind: "all", cellars }}
      bottles={bottles}
      bottleCount={statusCounts[status]}
      capped={false}
      search={search}
      status={status}
      statusCounts={statusCounts}
      canEdit
      empty={empty}
      kinds={kindsHeld(counts.itemCounts)}
      openCount={counts.openCounts.total}
      body={
        empty ? (
          <AllEmpty />
        ) : finishedView ? (
          <Suspense
            key={`diary-${search}`}
            fallback={<CellarItemsGridSkeleton />}
          >
            <Finished search={search} types={parseItemTypes(parsed.types)} />
          </Suspense>
        ) : undefined
      }
    />
  );
}
