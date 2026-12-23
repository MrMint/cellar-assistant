import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { cache, Suspense } from "react";
import { ErrorState } from "@/components/app/EmptyState";
import { canAddToCellar } from "@/components/cellar/adapter";
import { CellarItemsGridSkeleton } from "@/components/cellar/CellarItemsGridSkeleton";
import { CellarSearchElsewhere } from "@/components/cellar/CellarSearchElsewhere";
import type { CellarStatus } from "@/components/cellar/cellarItemsQuery";
import { FinishedDiaryServer } from "@/components/cellar/FinishedDiaryServer";
import {
  CellarInfoFragment,
  GetCellarInfoQuery,
} from "@/components/cellar/fragments";
import { CellarList } from "@/components/cellar/list/CellarList";
import { EmptyShelf, ShelfRetry } from "@/components/cellar/list/EmptyShelf";
import {
  loadNeedsDetailsCount,
  loadWholeCellar,
} from "@/components/cellar/list/load";
import { kindsHeld, listSortOf } from "@/components/cellar/list/model";
import { readFragment } from "@/lib/api/graphql";
import { isNotFound, unwrapResult } from "@/lib/api/result";
import { apiServerQuery } from "@/lib/api/urql-server";
import { getTimeZoneFromCookie } from "@/lib/time-zone/server";
import { getViewerId } from "@/utilities/auth-server";
import { CellarOpenCountQuery } from "../edit/query";
import {
  itemsSearchParamsCache,
  parseCellarStatus,
  parseItemTypes,
} from "./searchParams";

interface CellarItemsPageProps {
  params: Promise<{ cellarId: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}

/**
 * `/cellars/[cellarId]/items` — the cellar list (C1; boards
 * combined/Cellar-flow, areas/Cellars-Shelves, desktop/Cellar): the name and
 * its bottles, the search and Arrange, the Open and kind counts, the
 * Needs-details count, then every bottle as the Arrange sheet says (A–Z,
 * by maker, by style, shelves, or a sort). The old overview at
 * `/cellars/[cellarId]` redirects here.
 *
 * The server reads the whole cellar (`loadWholeCellar`); arranging and
 * filtering happen on the client, so they are instant and the URL keeps
 * them (`?sort=`, `?types=`, `?open=1`, `?view=rows`). A search and the Show
 * segment (`?search=`, `?status=`) read again: a search narrows by name and
 * meaning, and asks your other cellars too ("Lagavulin is in Bar Cart").
 * Under "Finished" the list is the diary.
 */
/** One cellar header read per request, for the page and its title (X21). */
const loadCellarInfo = cache((cellarId: string) =>
  apiServerQuery(GetCellarInfoQuery, { cellarId }),
);

export async function generateMetadata({
  params,
}: Pick<CellarItemsPageProps, "params">): Promise<Metadata> {
  const { cellarId } = await params;
  const result = unwrapResult(
    (await loadCellarInfo(cellarId)).cellar,
    "Cellar",
  );
  return {
    title: result.ok
      ? readFragment(CellarInfoFragment, result.data).name
      : "Cellar",
  };
}

export default async function CellarItemsPage({
  params,
  searchParams,
}: CellarItemsPageProps) {
  const { cellarId } = await params;
  const parsed = itemsSearchParamsCache.parse(await searchParams);
  const search = parsed.search;
  const status = parseCellarStatus(parsed.status);
  const searching = search.trim() !== "";
  const finished = status === "finished";

  const [info, viewerId, whole, needsDetails, timeZone, open] =
    await Promise.all([
      loadCellarInfo(cellarId),
      getViewerId(),
      finished
        ? null
        : loadWholeCellar(cellarId, {
            search,
            status,
            sort: listSortOf(parsed.sort),
          }),
      loadNeedsDetailsCount(cellarId),
      getTimeZoneFromCookie(),
      // W2-11: a search's tiles are only the matches; the summary's open
      // count is the cellar's. A failed read leaves "· N open" out.
      searching && !finished
        ? apiServerQuery(CellarOpenCountQuery, { cellarId }).catch(() => null)
        : null,
    ]);
  const openCell = open?.cellar;
  const openCount =
    openCell?.__typename === "Cellar"
      ? (openCell.open?.bottleCount ?? null)
      : null;

  const result = unwrapResult(info.cellar, "Cellar");
  if (!result.ok) {
    // §1.6: "no such cellar" and "not yours to see" are one answer.
    if (isNotFound(result.error)) notFound();
    return (
      <ErrorState
        title="Can't open this cellar"
        reason={result.error.message}
      />
    );
  }
  const cellar = readFragment(CellarInfoFragment, result.data);
  if (whole !== null && !whole.ok) {
    // Cellars-desktop `shelf-error`: the cellar's name, an outlined retry.
    return (
      <ErrorState
        title={`Couldn’t load ${cellar.name}`}
        reason={whole.error.message}
        action={<ShelfRetry />}
      />
    );
  }

  const canAdd = canAddToCellar(cellar, viewerId);
  const inCellar = cellar.itemCounts.total;
  const statusCounts: Record<CellarStatus, number> = {
    "in-cellar": inCellar,
    finished: cellar.finishedCount,
    all: inCellar + cellar.finishedCount,
  };
  const empty = inCellar === 0 && cellar.finishedCount === 0;

  const body = empty ? (
    <EmptyShelf cellarId={cellarId} cellarName={cellar.name} canAdd={canAdd} />
  ) : finished ? (
    <Suspense key={`diary-${search}`} fallback={<CellarItemsGridSkeleton />}>
      <FinishedDiaryServer
        cellarId={cellarId}
        search={search}
        types={parseItemTypes(parsed.types)}
        timeZone={timeZone ?? "UTC"}
        canAdd={canAdd}
      />
    </Suspense>
  ) : undefined;

  return (
    <CellarList
      source={{ kind: "cellar", id: cellarId, name: cellar.name }}
      bottles={whole?.bottles ?? []}
      bottleCount={statusCounts[status]}
      capped={whole?.capped ?? false}
      search={search}
      status={status}
      statusCounts={statusCounts}
      needsDetails={needsDetails}
      canEdit={canAdd}
      privacy={canAdd ? cellar.privacy : null}
      place={cellar.place?.displayName ?? cellar.place?.name ?? null}
      ownerName={cellar.createdBy?.displayName ?? null}
      empty={empty}
      kinds={kindsHeld(cellar.itemCounts)}
      openCount={openCount}
      body={body}
      elsewhere={
        searching ? (
          <Suspense key={`elsewhere-${search}`} fallback={null}>
            <CellarSearchElsewhere cellarId={cellarId} search={search} />
          </Suspense>
        ) : undefined
      }
    />
  );
}
