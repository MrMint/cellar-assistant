"use client";

import { useEffect, useState } from "react";
import { type OperationResult, useClient } from "urql";
import { BatchEntriesQuery } from "@/lib/api/batch";
import type { ResultOf } from "@/lib/api/graphql";

/** The address of "See them": All bottles, only what a batch's Undo left. */
export const STAYED_PARAM = "stayed";
export const stayedHref = (batchId: string): string =>
  `/cellars/all?status=all&${STAYED_PARAM}=${encodeURIComponent(batchId)}`;

const PAGE = 100;

export type Stayed = {
  /** The bottles that stayed; null while they are read, or with no batch. */
  ids: ReadonlySet<string> | null;
  failed: boolean;
};
const NONE: Stayed = { ids: null, failed: false };

/** The bottles an Undo left where they are, poured or moved since. */
export function useStayed(batchId: string | null): Stayed {
  const client = useClient();
  const [stayed, setStayed] = useState<Stayed & { of: string | null }>({
    ...NONE,
    of: null,
  });
  useEffect(() => {
    if (batchId === null) return;
    let live = true;
    const read = async () => {
      const ids = new Set<string>();
      let after: string | null = null;
      for (;;) {
        const page: OperationResult<ResultOf<typeof BatchEntriesQuery>> =
          await client
            .query(
              BatchEntriesQuery,
              { id: batchId, status: ["STAYED"], first: PAGE, after },
              { requestPolicy: "network-only" },
            )
            .toPromise();
        if (!live) return;
        const entries = page.data?.bottleBatch?.entries;
        if (entries === undefined) {
          setStayed({ ids: null, failed: true, of: batchId });
          return;
        }
        for (const { node } of entries.edges)
          if (node.cellarItemId !== null) ids.add(node.cellarItemId);
        const next: string | null = entries.pageInfo.hasNextPage
          ? entries.pageInfo.endCursor
          : null;
        if (next === null) break;
        after = next;
      }
      setStayed({ ids, failed: false, of: batchId });
    };
    void read();
    return () => {
      live = false;
    };
  }, [batchId, client]);
  return stayed.of === batchId ? stayed : NONE;
}
