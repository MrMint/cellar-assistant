import type { ResultOf } from "@/lib/api/graphql";
import { type ApiFailure, unwrapResult } from "@/lib/api/result";
import { apiServerQuery } from "@/lib/api/urql-server";
import { CELLAR_STATUSES, type CellarStatus } from "../cellarItemsQuery";
import {
  CellarNeedsDetailsCountQuery,
  GetCellarListByOffsetQuery,
  GetCellarListQuery,
} from "../fragments";
import type { ListBottle } from "./model";
import { readAllPages } from "./pages";
import { listBottleFromNode } from "./read";

/** The API's page cap (`first`: 1 to 100). */
const PAGE = 100;

export type WholeCellar =
  | {
      ok: true;
      bottles: ListBottle[];
      /** Bottles (×N counted), not tiles: the header's "240 bottles". */
      bottleCount: number;
      /** Always false: the read has no cap now (F-145); kept for callers. */
      capped: false;
    }
  | { ok: false; error: ApiFailure };

type ListPage = ResultOf<typeof GetCellarListQuery>;
type ListGroups = Extract<
  NonNullable<ListPage["cellar"]>,
  { __typename: "Cellar" }
>["itemGroups"];

/**
 * Every tile of a cellar (or of a search in it). The arrangements need the
 * whole list (`model.ts`), so every page is read: page 1, then pages 2..n at
 * once by `offset` (`readAllPages`), two GraphQL rounds however big. An API
 * without `offset` gets the cursor walk instead (FR-1, in `readAllPages`).
 */
export async function loadWholeCellar(
  cellarId: string,
  args: {
    search: string;
    status: CellarStatus;
    /** The API order; Activity is the server's alone (CEL-26). */
    sort?: "NAME_ASC" | "ACTIVITY_DESC";
  },
): Promise<WholeCellar> {
  const search = args.search.trim();
  const status =
    CELLAR_STATUSES.find((entry) => entry.value === args.status)?.api ??
    "ACTIVE";
  const filters = {
    cellarId,
    first: PAGE,
    status,
    search: search || null,
    sort: args.sort ?? "NAME_ASC",
  };
  /** Page 1 and the cursor walk: no `$offset`, so an older API takes it. */
  const read = (after: string | null) =>
    apiServerQuery(GetCellarListQuery, { ...filters, after });
  const readAt = (offset: number) =>
    apiServerQuery(GetCellarListByOffsetQuery, { ...filters, offset });

  const firstResult = unwrapResult((await read(null)).cellar, "Cellar");
  if (!firstResult.ok) return { ok: false, error: firstResult.error };

  let error: ApiFailure | null = null;
  const groupsOf = async (
    data: Promise<Pick<ListPage, "cellar">>,
  ): Promise<ListGroups | null> => {
    const result = unwrapResult((await data).cellar, "Cellar");
    if (result.ok) return result.data.itemGroups;
    error ??= result.error;
    return null;
  };
  const { pages } = await readAllPages<ListGroups>({
    first: firstResult.data.itemGroups,
    pageSize: PAGE,
    info: (groups) => ({
      totalCount: groups.totalCount ?? null,
      hasNextPage: groups.pageInfo.hasNextPage,
      endCursor: groups.pageInfo.endCursor,
    }),
    byOffset: (offset) => groupsOf(readAt(offset)),
    byCursor: (after) => groupsOf(read(after)),
  });
  if (error !== null) return { ok: false, error };

  const bottles: ListBottle[] = [];
  let bottleCount = 0;
  for (const groups of pages) {
    bottleCount = groups.bottleCount ?? bottleCount;
    for (const edge of groups.edges) {
      bottles.push(listBottleFromNode(cellarId, edge.node));
    }
  }
  return { ok: true, bottles, bottleCount, capped: false };
}

/** MC-drafts: the cellar's Needs-details count; 0 when it cannot be read. */
export async function loadNeedsDetailsCount(cellarId: string): Promise<number> {
  try {
    const data = await apiServerQuery(CellarNeedsDetailsCountQuery, {
      cellarId,
    });
    return data.needsDetailsCount ?? 0;
  } catch {
    return 0;
  }
}
