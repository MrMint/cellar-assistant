"use client";

import { useState, useSyncExternalStore } from "react";
import { useQuery } from "urql";
import { type BottleBatch, LastBatchQuery, toBatch } from "@/lib/api/batch";
import { StoppedBatchQuery } from "@/lib/api/to-finish";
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
  const last = data?.me?.lastBatch;
  return useShown(list, fetching, [
    start,
    // While the list changes, `data` may still be the last one's.
    last != null && JSON.stringify(operation?.variables) === list
      ? toBatch(last)
      : null,
  ]);
}

/** The batch on screen: the newest offered, until a newer one is. */
function useShown(
  list: string,
  fetching: boolean,
  offered: readonly (BottleBatch | null)[],
): LastBatch {
  const [held, setShown] = useState<{
    list: string;
    batch: BottleBatch | null;
    away: boolean;
  }>({ list, batch: null, away: false });
  let shown = held.list === list ? held : { list, batch: null, away: false };
  for (const next of offered) {
    if (
      next !== null &&
      (shown.batch === null ||
        (next.id !== shown.batch.id &&
          Date.parse(next.createdAt) > Date.parse(shown.batch.createdAt)))
    ) {
      shown = { list, batch: next, away: false };
    }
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

/** The stopped batch put away on this device: only the newest is ever shown. */
const AWAY = "ca-stopped-batch-away";
const onAway = new EventTarget();
const readAway = (): string | null => {
  try {
    return localStorage.getItem(AWAY);
  } catch {
    return null;
  }
};
const watchAway = (changed: () => void) => {
  onAway.addEventListener("away", changed);
  return () => onAway.removeEventListener("away", changed);
};

/**
 * LB26: behind the last batch, one that was stopped with some left. It stays
 * in sight until it is gone on with, undone, or put away with its ✕, which
 * holds for later visits too.
 */
export function useStoppedBatch({
  actions,
  start = null,
  last,
}: {
  readonly actions: readonly BatchAction[];
  readonly start?: BottleBatch | null;
  /** The one that is shown as the last: never twice. */
  readonly last: string | null;
}): LastBatch {
  const variables = { actions: [...actions] };
  const [{ data, fetching }] = useQuery({
    query: StoppedBatchQuery,
    variables,
    requestPolicy: "cache-and-network",
  });
  const found = data?.me?.stoppedBatch;
  const live = useShown(JSON.stringify(variables), fetching, [
    start,
    found == null ? null : toBatch(found),
  ]);
  const away = useSyncExternalStore(watchAway, readAway, () => null);
  const id = live.batch?.id ?? null;
  return {
    ...live,
    batch: id === null || id === last || id === away ? null : live.batch,
    dismiss: () => {
      live.dismiss();
      if (id === null) return;
      try {
        localStorage.setItem(AWAY, id);
      } catch {
        // Private mode: it is away for this visit.
      }
      onAway.dispatchEvent(new Event("away"));
    },
  };
}
