import type { Client, OperationResult } from "urql";
import { BatchEntriesQuery } from "@/lib/api/batch";
import type { ResultOf, VariablesOf } from "@/lib/api/graphql";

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
