import type { ApiItemType } from "@/components/cellar-api/itemTypes";
import {
  AllBottlesByOffsetQuery,
  AllBottlesCountsQuery,
  AllBottlesQuery,
} from "@/lib/api/all-bottles";
import type { ResultOf } from "@/lib/api/graphql";
import { unwrapResult } from "@/lib/api/result";
import { apiServerQuery } from "@/lib/api/urql-server";
import { CELLAR_STATUSES, type CellarStatus } from "../cellarItemsQuery";
import { AllBottlesCellarsQuery, AllBottlesDiaryQuery } from "../fragments";
import { type AllDiaryEntry, diaryEntriesOf } from "./all-diary";
import type { ListBottle, ListCellar } from "./model";
import { type PageInfoOf, readAllPages } from "./pages";
import { listBottleFromNode } from "./read";

/** The API's page cap (`first`: 1 to 100). */
const PAGE = 100;

const infoOf = (groups: {
  totalCount: number | null;
  pageInfo: { hasNextPage: boolean; endCursor: string | null };
}): PageInfoOf => ({
  totalCount: groups.totalCount ?? null,
  hasNextPage: groups.pageInfo.hasNextPage,
  endCursor: groups.pageInfo.endCursor ?? null,
});

/** `me` is null only for nobody signed in, which the layout already stops. */
const mine = <T>(me: T | null | undefined): T => {
  if (me === null || me === undefined) throw new Error("No viewer to read.");
  return me;
};

type Groups = NonNullable<ResultOf<typeof AllBottlesQuery>["me"]>["itemGroups"];

/**
 * Every tile of every cellar of yours (or of a search in them), read as one
 * cellar's list is (`loadWholeCellar`): page 1, then the rest at once. A
 * failed page throws, for the page's own error boundary, so a part of the
 * list never passes for all of it.
 */
export async function loadAllBottles(args: {
  search: string;
  status: CellarStatus;
  sort?: "NAME_ASC" | "ACTIVITY_DESC";
}): Promise<ListBottle[]> {
  const filters = {
    first: PAGE,
    status:
      CELLAR_STATUSES.find((entry) => entry.value === args.status)?.api ??
      "ACTIVE",
    search: args.search.trim() || null,
    sort: args.sort ?? "NAME_ASC",
  };
  const byCursor = async (after: string | null): Promise<Groups> =>
    mine((await apiServerQuery(AllBottlesQuery, { ...filters, after })).me)
      .itemGroups;
  const { pages } = await readAllPages<Groups>({
    first: await byCursor(null),
    pageSize: PAGE,
    info: infoOf,
    byOffset: async (offset) =>
      mine(
        (await apiServerQuery(AllBottlesByOffsetQuery, { ...filters, offset }))
          .me,
      ).itemGroups,
    byCursor,
  });
  return pages.flatMap((groups) =>
    groups.edges.map(({ node: { cellar, group } }) => ({
      ...listBottleFromNode(cellar.id, group),
      cellar: { id: cellar.id, name: cellar.name },
      where: cellar.name,
    })),
  );
}

/** The bottles by kind, the open ones, and how many cellars hold them. */
export const loadAllCounts = async () =>
  mine((await apiServerQuery(AllBottlesCountsQuery, {})).me).collectionStats;

/** Your cellars in Cellars' order, and how many bottles are finished. */
export async function loadAllCellars(): Promise<{
  cellars: ListCellar[];
  finished: number;
}> {
  const cellars: ListCellar[] = [];
  let finished = 0;
  let after: string | null = null;
  do {
    const data: ResultOf<typeof AllBottlesCellarsQuery> = await apiServerQuery(
      AllBottlesCellarsQuery,
      { after },
    );
    finished = mine(data.me).finished.bottleCount;
    const page = unwrapResult(data.myCellars, "CellarConnection");
    if (!page.ok) throw new Error(page.error.message);
    for (const { node } of page.data.edges)
      cellars.push({ id: node.id, name: node.name });
    after = page.data.pageInfo.hasNextPage
      ? (page.data.pageInfo.endCursor ?? null)
      : null;
  } while (after !== null);
  return { cellars, finished };
}

type FinishedGroups = NonNullable<
  ResultOf<typeof AllBottlesDiaryQuery>["me"]
>["itemGroups"];

/** Every finished bottle of yours, one entry each, latest finished first. */
export async function loadAllFinished(args: {
  search: string;
  types: readonly ApiItemType[];
}): Promise<{
  entries: AllDiaryEntry[];
  bottleCount: number;
  meaning: FinishedGroups["meaning"];
}> {
  const read = async (
    at: { after: string } | { offset: number } | object,
  ): Promise<FinishedGroups> =>
    mine(
      (
        await apiServerQuery(AllBottlesDiaryQuery, {
          first: PAGE,
          types: args.types.length > 0 ? [...args.types] : null,
          search: args.search.trim() || null,
          ...at,
        })
      ).me,
    ).itemGroups;
  const first = await read({});
  const { pages } = await readAllPages<FinishedGroups>({
    first,
    pageSize: PAGE,
    info: infoOf,
    byOffset: (offset) => read({ offset }),
    byCursor: (after) => read({ after }),
  });
  return {
    entries: diaryEntriesOf(
      pages.flatMap((groups) => groups.edges.map((edge) => edge.node)),
    ),
    bottleCount: first.bottleCount,
    meaning: first.meaning,
  };
}
