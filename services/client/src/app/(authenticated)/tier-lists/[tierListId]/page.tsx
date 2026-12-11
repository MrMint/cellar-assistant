import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { cache } from "react";
import { readAllPages } from "@/components/cellar/list/pages";
import {
  type TierListItemNode,
  tierListDataFrom,
} from "@/components/tier-list/adapter";
import {
  GetTierListItemsByOffsetQuery,
  GetTierListItemsPageQuery,
  GetTierListQuery,
  LIST_ENTRY_CAP,
  TIER_LIST_ITEMS_PAGE_SIZE,
} from "@/components/tier-list/queries";
import { TierListViewPage } from "@/components/tier-list/TierListViewPage";
import { isNotFound, unwrapResult } from "@/lib/api/result";
import { apiServerQuery } from "@/lib/api/urql-server";
import { getViewerId } from "@/utilities/auth-server";
import { ListLoadError } from "./ListLoadError";

/** One page of entries, as page 1 and pages 2..n both carry it. */
type EntryPage = {
  totalCount?: number | null;
  pageInfo: { hasNextPage: boolean; endCursor: string | null };
  edges: { node: TierListItemNode }[];
};

/**
 * L26: the page reads the whole list, so the desktop's band index and filter
 * counts are the list's own, up to 1,000 entries (ten pages of 100); past
 * that it says so (`cappedTotal`).
 */
const MAX_ENTRY_PAGES = LIST_ENTRY_CAP / TIER_LIST_ITEMS_PAGE_SIZE;

/**
 * `/tier-lists/[id]` — the old server page (`82450ad1`): every entry resolved
 * to plain display data here, `TierListViewPage` on the client.
 *
 * - `tier_lists_by_pk` + a hand-parsed lock query → `tierList(id:)`, one
 *   result union (`NotFoundError` = `notFound()`, as a null row was).
 * - `TierList.items` pages at 100; every page is read, because the board
 *   holds every entry and a reorder must name a band's full membership.
 *   Page 1 rides with the list; pages 2..n are the entries alone
 *   (`GetTierListItemsByOffsetQuery`), read at once by `offset` (C4, M14);
 *   an API without `offset` gets the cursor walk
 *   (`GetTierListItemsPageQuery`) instead (FR-1, in `readAllPages`).
 * - The viewer's own scores ride on each row: `Item.myReview` (G7) and
 *   `Place.myInteraction` (G16), replacing the old `GetUserItemReviews` round
 *   trip and `user_place_interactions`; the owner's beside them
 *   (`TierListItem.ownerReview`, X23).
 * - D4: `editHistory` (the owner's Undo / Redo) rides on the first page.
 */
/** The first page, once per request, for the page and its title (X21). */
const loadFirstPage = cache((tierListId: string) =>
  apiServerQuery(GetTierListQuery, {
    id: tierListId,
    first: TIER_LIST_ITEMS_PAGE_SIZE,
    after: null,
  }),
);

export async function generateMetadata({
  params,
}: {
  params: Promise<{ tierListId: string }>;
}): Promise<Metadata> {
  const { tierListId } = await params;
  const result = unwrapResult(
    (await loadFirstPage(tierListId)).tierList,
    "TierList",
  );
  return { title: result.ok ? result.data.name : "List" };
}

export default async function TierListPage({
  params,
}: {
  params: Promise<{ tierListId: string }>;
}) {
  const { tierListId } = await params;
  const [first, viewerId] = await Promise.all([
    loadFirstPage(tierListId),
    getViewerId(),
  ]);

  const result = unwrapResult(first.tierList, "TierList");
  if (!result.ok) {
    if (isNotFound(result.error)) notFound();
    return <ListLoadError message={result.error.message} />;
  }
  const tierList = result.data;

  const pageOf = (data: Awaited<ReturnType<typeof readByCursor>>) => {
    const next = unwrapResult(data.tierList, "TierList");
    return next.ok ? next.data.items : null;
  };
  const readByCursor = (after: string) =>
    apiServerQuery(GetTierListItemsPageQuery, {
      id: tierListId,
      first: TIER_LIST_ITEMS_PAGE_SIZE,
      after,
    });
  const { pages } = await readAllPages<EntryPage>({
    first: tierList.items,
    pageSize: TIER_LIST_ITEMS_PAGE_SIZE,
    maxPages: MAX_ENTRY_PAGES,
    info: (page) => ({
      totalCount: page.totalCount ?? null,
      hasNextPage: page.pageInfo.hasNextPage,
      endCursor: page.pageInfo.endCursor,
    }),
    byOffset: async (offset) =>
      pageOf(
        await apiServerQuery(GetTierListItemsByOffsetQuery, {
          id: tierListId,
          first: TIER_LIST_ITEMS_PAGE_SIZE,
          offset,
        }),
      ),
    byCursor: async (after) => pageOf(await readByCursor(after)),
  });
  const nodes: TierListItemNode[] = pages.flatMap((page) =>
    page.edges.map((edge) => edge.node),
  );

  const { data, insightsData, updatedAt } = tierListDataFrom(
    tierList,
    nodes,
    viewerId,
    tierList.editHistory ?? null,
  );

  const total = tierList.items.totalCount ?? null;
  const cappedTotal = total !== null && total > nodes.length ? total : null;

  return (
    <TierListViewPage
      data={data}
      insightsData={insightsData}
      cappedTotal={cappedTotal}
      updatedAt={updatedAt}
    />
  );
}
