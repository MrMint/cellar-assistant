"use client";

import { useState } from "react";
import { useQuery } from "urql";
import { type BottleBatch, LastBatchQuery, toBatch } from "@/lib/api/batch";
import type { BatchAction } from "./batch-words";
import { type Batch, useBatch } from "./useBatch";

export type LastBatchOptions = {
  /** Only one that touched this cellar. */
  readonly cellarId?: string;
  readonly actions?: readonly BatchAction[];
  /** The one the server's page was drawn with. */
  readonly start?: BottleBatch | null;
};

export type LastBatch = Batch & {
  /** This screen's own write: shown at once, whatever was shown before. */
  readonly follow: (batch: BottleBatch) => void;
  /** ✕ (LB2): puts this one away here, until another takes over. */
  readonly dismiss: () => void;
};

/**
 * The line a list shows: the last batch, live, with its acts.
 *
 * Once undone it is no longer the server's last batch, and every batch write
 * drops the answer held (`batch-lists.ts`). So the one on screen stays, with
 * what became of it, until the person leaves or a newer one takes over: never
 * an older one that can still be undone (R-326).
 */
export function useLastBatch({
  cellarId,
  actions,
  start = null,
}: LastBatchOptions = {}): LastBatch {
  const variables = {
    cellarId: cellarId ?? null,
    actions: actions === undefined ? null : [...actions],
  };
  const [{ data, fetching, operation }] = useQuery({
    query: LastBatchQuery,
    variables,
    requestPolicy: "cache-and-network",
  });
  const list = JSON.stringify(variables);
  const [held, setShown] = useState<{
    list: string;
    batch: BottleBatch | null;
    away: boolean;
  }>({ list, batch: null, away: false });
  let shown = held.list === list ? held : { list, batch: null, away: false };
  const offer = (next: Pick<BottleBatch, "id" | "createdAt">): boolean =>
    shown.batch === null ||
    (next.id !== shown.batch.id &&
      Date.parse(next.createdAt) > Date.parse(shown.batch.createdAt));
  if (start !== null && offer(start)) {
    shown = { list, batch: start, away: false };
  }
  const last = data?.me?.lastBatch;
  // While the list changes, `data` may still be the last one's.
  if (
    last != null &&
    JSON.stringify(operation?.variables) === list &&
    offer(last)
  ) {
    shown = { list, batch: toBatch(last), away: false };
  }
  if (shown !== held) setShown(shown);

  const live = useBatch(shown.batch?.id ?? null, { start: shown.batch });
  return {
    ...live,
    batch: shown.away ? null : live.batch,
    loading: shown.batch === null ? fetching : live.loading,
    follow: (batch) => setShown({ list, batch, away: false }),
    dismiss: () => setShown((now) => ({ ...now, away: true })),
  };
}
