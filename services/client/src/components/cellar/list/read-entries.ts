import type { Client, OperationResult } from "urql";
import type { BatchAction } from "@/components/batch/batch-words";
import { BatchEntriesQuery } from "@/lib/api/batch";
import { graphql, type ResultOf, type VariablesOf } from "@/lib/api/graphql";

const PAGE = 100;

type Answer = ResultOf<typeof BatchEntriesQuery>;
export type BatchEntry = NonNullable<
  Answer["bottleBatch"]
>["entries"]["edges"][number]["node"];

/** Every entry of a batch with one of these statuses; null: not read. */
export async function readEntries(
  client: Client,
  id: string,
  status: VariablesOf<typeof BatchEntriesQuery>["status"],
  live: () => boolean,
): Promise<readonly BatchEntry[] | null> {
  const all: BatchEntry[] = [];
  let after: string | null = null;
  for (;;) {
    const page: OperationResult<Answer> = await client
      .query(
        BatchEntriesQuery,
        { id, status, first: PAGE, after },
        { requestPolicy: "network-only" },
      )
      .toPromise();
    const entries = page.data?.bottleBatch?.entries;
    if (!live() || entries === undefined) return null;
    all.push(...entries.edges.map(({ node }) => node));
    if (!entries.pageInfo.hasNextPage || entries.pageInfo.endCursor === null)
      return all;
    after = entries.pageInfo.endCursor;
  }
}

/** The bottles a batch changed: what is left of a stopped one is the rest. */
export const SelectBatchBottlesQuery = graphql(`
  query SelectBatchBottles($id: ID!) {
    bottleBatch(id: $id) {
      __typename
      id
      bottleIds
    }
  }
`);

export type BatchSplit = {
  /** Done with: they went, or there was nothing to do for them. */
  went: ReadonlySet<string>;
  /** Failed because they no longer exist (or are no longer yours). */
  gone: ReadonlySet<string>;
};

/** What became of the bottles of a batch that ended early; null: not read. */
export async function readSplit(
  client: Client,
  batch: {
    id: string;
    action: BatchAction;
    bottlesFailed: number;
    bottlesSkipped: number;
  },
  live: () => boolean,
): Promise<BatchSplit | null> {
  const { data } = await client
    .query(
      SelectBatchBottlesQuery,
      { id: batch.id },
      { requestPolicy: "network-only" },
    )
    .toPromise();
  const ids = data?.bottleBatch?.bottleIds;
  if (!live() || ids === undefined) return null;
  // A move's skipped ones were in the cellar already: the caller knows them.
  const skipped = batch.action !== "MOVE" && batch.bottlesSkipped > 0;
  const others =
    batch.bottlesFailed > 0 || skipped
      ? await readEntries(
          client,
          batch.id,
          skipped ? ["FAILED", "SKIPPED"] : ["FAILED"],
          live,
        )
      : [];
  if (others === null) return null;
  const idsOf = (is: (entry: BatchEntry) => boolean) =>
    others.flatMap((e) =>
      is(e) && e.cellarItemId !== null ? [e.cellarItemId] : [],
    );
  return {
    went: new Set([...ids, ...idsOf((e) => e.status === "SKIPPED")]),
    gone: new Set(
      idsOf((e) => e.status === "FAILED" && e.code === "NOT_FOUND"),
    ),
  };
}
