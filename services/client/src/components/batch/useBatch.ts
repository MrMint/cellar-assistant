"use client";

import { useState } from "react";
import { useClient, useQuery } from "urql";
import { useBackgroundRefresh } from "@/hooks/useBackgroundRefresh";
import { useReread } from "@/hooks/useReread";
import {
  type BatchResult,
  type BottleBatch,
  BottleBatchQuery,
  resumeBatch,
  stopBatch,
  toBatch,
  undoBatch,
} from "@/lib/api/batch";
import type { ApiFailure } from "@/lib/api/result";
import type { BatchBusy } from "./BatchProgress";
import { isBatchMoving, problemWords, resumeRetries } from "./batch-words";
import { useBatchPolling } from "./useBatchPolling";

export type Batch = {
  /** Null while it is read, and for one that is gone (over a week old). */
  readonly batch: BottleBatch | null;
  /** The first read is away. */
  readonly loading: boolean;
  /** The act whose answer is awaited. */
  readonly busy: BatchBusy;
  /** What the last act came back with, in words, and as it was. */
  readonly problem: string | null;
  readonly failure: ApiFailure | null;
  readonly stop: () => Promise<void>;
  readonly undo: () => Promise<void>;
  /** The rest, or the failed ones: what `resumeWords` says. */
  readonly resume: () => Promise<void>;
};

type Act = Exclude<BatchBusy, null>;

/**
 * One batch, live (LB17): asked for every 2 s while it runs, and its three
 * acts. When it ends, graphcache drops the lists it touched
 * (`lib/api/batch-lists.ts`) and the server's pages are refreshed.
 *
 * `id` is the one its write was given, or `LastBatchQuery`'s; null is none.
 */
export function useBatch(id: string | null): Batch {
  const client = useClient();
  const refresh = useBackgroundRefresh();
  const variables = { id: id ?? "" };
  const [{ data, fetching }] = useQuery({
    query: BottleBatchQuery,
    variables,
    pause: id === null,
    // Coming back to it: what is held shows, and is asked for again.
    requestPolicy: "cache-and-network",
  });
  const reread = useReread(BottleBatchQuery, variables);

  // A poll that failed answers no data. The batch goes on all the same, so
  // the last one known stays, and is asked for again.
  const [known, setKnown] = useState<{
    fields: NonNullable<typeof data>["bottleBatch"];
    of: string | null;
  }>({ fields: null, of: id });
  const now = data?.bottleBatch;
  // While `id` changes, `data` may still be the last one's.
  const fresh = now === null || (now !== undefined && now.id === id);
  if (known.of !== id) {
    setKnown({ fields: fresh ? now : null, of: id });
  } else if (fresh && now !== known.fields) {
    setKnown({ fields: now, of: id });
  }
  const fields = known.of === id ? known.fields : null;
  const batch = fields === null ? null : toBatch(fields);

  useBatchPolling(batch?.status, {
    ask: () => void reread(),
    onSettled: refresh,
  });

  const [act, setAct] = useState<{
    of: string | null;
    busy: BatchBusy;
    problem: string | null;
    failure: ApiFailure | null;
  }>({ of: id, busy: null, problem: null, failure: null });
  const mine = act.of === id ? act : null;

  const run = async (
    name: Act,
    write: (id: string) => Promise<BatchResult>,
  ) => {
    if (id === null || mine?.busy) return;
    setAct({ of: id, busy: name, problem: null, failure: null });
    const result = await write(id);
    setAct((last) =>
      last.of !== id
        ? last
        : {
            of: id,
            busy: null,
            problem: result.ok ? null : problemWords(name, result.error),
            failure: result.ok ? null : result.error,
          },
    );
    if (result.ok) {
      // Over in one answer: no poll sees it end.
      if (
        !isBatchMoving(result.data.status) &&
        (batch === null || !isBatchMoving(batch.status))
      ) {
        refresh();
      }
    } else if (result.error.code === "CONFLICT") {
      // It is not as it was drawn: show how it is.
      void reread();
    }
  };

  return {
    batch,
    loading: id !== null && batch === null && fetching,
    busy: mine?.busy ?? null,
    problem: mine?.problem ?? null,
    failure: mine?.failure ?? null,
    stop: () => run("stop", (batchId) => stopBatch(client, batchId)),
    undo: () => run("undo", (batchId) => undoBatch(client, batchId)),
    resume: () =>
      run("resume", (batchId) =>
        resumeBatch(client, batchId, batch !== null && resumeRetries(batch)),
      ),
  };
}
