"use client";

import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { useQuery } from "urql";
import { useReread } from "@/hooks/useReread";
import { type BottleBatch, LastBatchQuery, toBatch } from "@/lib/api/batch";
import { StoppedBatchQuery } from "@/lib/api/to-finish";
import { type BatchAction, batchState } from "./batch-words";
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
  /** To finish's ✕ (LB44): a stopped one is named nowhere any more. */
  readonly putAway: () => void;
};

/**
 * The line a list shows: the last batch, live, with its acts.
 *
 * Once undone it is no longer the server's last batch, and every batch write
 * drops the answer held (`batch-lists.ts`). So the one on screen stays, with
 * what became of it, until the person leaves or a newer one takes over: never
 * an older one that can still be undone (R-326).
 *
 * One that was stopped and put away on To finish isn't shown (LB44).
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
  const away = useSyncExternalStore(watchAway, readAway, () => "");
  const live = useShown(list, fetching, [
    start,
    // While the list changes, `data` may still be the last one's.
    last != null && JSON.stringify(operation?.variables) === list
      ? toBatch(last)
      : null,
  ]);
  const hidden =
    live.batch !== null &&
    batchState(live.batch) === "stopped" &&
    isAway(away, live.batch.id);
  return hidden ? { ...live, batch: null } : live;
}

/** The batch on screen: the newest offered, until a newer one is. */
function useShown(
  list: string,
  fetching: boolean,
  offered: readonly (BottleBatch | null)[],
  /** Never this one: an older one may take its place. */
  passed: (batch: BottleBatch) => boolean = () => false,
): LastBatch {
  const [held, setShown] = useState<{
    list: string;
    batch: BottleBatch | null;
    away: boolean;
  }>({ list, batch: null, away: false });
  let shown = held.list === list ? held : { list, batch: null, away: false };
  if (shown.batch !== null && passed(shown.batch)) {
    shown = { list, batch: null, away: false };
  }
  for (const next of offered) {
    if (
      next !== null &&
      !passed(next) &&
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
    putAway: () => {
      if (shown.batch !== null) addAway(shown.batch.id);
    },
  };
}

/** The stopped batches put away on this device, the latest first. */
const AWAY = "ca-stopped-batch-away";
/** More than are ever stopped and still named by the server. */
const AWAY_MAX = 20;
const onAway = new EventTarget();
/** For this visit, where nothing can be stored (private mode). */
let unstored = "";
const readAway = (): string => {
  try {
    return localStorage.getItem(AWAY) ?? unstored;
  } catch {
    return unstored;
  }
};
const idsOf = (away: string): string[] =>
  away.split(",").filter((id) => id !== "");
const isAway = (away: string, id: string): boolean => idsOf(away).includes(id);
const addAway = (id: string) => {
  const ids = new Set([id, ...idsOf(readAway())]);
  const away = [...ids].slice(0, AWAY_MAX).join(",");
  try {
    localStorage.setItem(AWAY, away);
  } catch {
    unstored = away;
  }
  onAway.dispatchEvent(new Event("away"));
};
const watchAway = (changed: () => void) => {
  onAway.addEventListener("away", changed);
  return () => onAway.removeEventListener("away", changed);
};

/**
 * LB26: behind the last batch, one that was stopped with some left. It stays
 * in sight until it is gone on with, undone, or put away with its ✕, which
 * holds for later visits too. One put away never hides another (LB47): the
 * server passes over those, and names the newest of the rest.
 *
 * Its rest can also go in, or be deleted, some other way (R-430). So each time
 * the page is read it is asked for again, and it goes once the server names it
 * neither as this nor as the last, which it is when the newer one was undone.
 */
export function useStoppedBatch({
  actions,
  start = null,
  last,
  read,
}: {
  readonly actions: readonly BatchAction[];
  readonly start?: BottleBatch | null;
  /** The one that is shown as the last: never twice. */
  readonly last: string | null;
  /** The page's read: another object each time it is read again. */
  readonly read: object | null;
}): LastBatch {
  const away = useSyncExternalStore(watchAway, readAway, () => "");
  const asks = { actions: [...actions] };
  const variables = {
    ...asks,
    ...(away === "" ? {} : { except: idsOf(away) }),
  };
  const [{ data, fetching }] = useQuery({
    query: StoppedBatchQuery,
    variables,
    requestPolicy: "cache-and-network",
  });
  const found = data?.me?.stoppedBatch;
  const [gone, setGone] = useState<string | null>(null);
  const live = useShown(
    JSON.stringify(asks),
    fetching,
    [start, found == null ? null : toBatch(found)].filter(
      (each) => each?.id !== gone,
    ),
    (batch) => isAway(away, batch.id),
  );
  const id = live.batch?.id ?? null;
  const stopped = live.batch !== null && batchState(live.batch) === "stopped";

  const askStopped = useReread(StoppedBatchQuery, variables);
  const askLast = useReread(LastBatchQuery, { cellarId: null, ...asks });
  const asked = useRef(0);
  // biome-ignore lint/correctness/useExhaustiveDependencies: once for each read of the page.
  useEffect(() => {
    asked.current += 1;
    if (id === null || !stopped) return;
    const mine = asked.current;
    void Promise.all([askStopped(), askLast()]).then(([behind, newest]) => {
      // One that failed says nothing.
      if (asked.current !== mine || behind?.me == null || newest?.me == null) {
        return;
      }
      const next = behind.me.stoppedBatch;
      if (next?.id === id || newest.me.lastBatch?.id === id) {
        setGone(null);
        return;
      }
      setGone(id);
      // The one behind it, which was not in sight.
      if (next != null) live.follow(toBatch(next));
    });
  }, [read]);

  const hidden = id === null || id === last || (id === gone && stopped);
  return {
    ...live,
    batch: hidden ? null : live.batch,
    dismiss: () => {
      live.dismiss();
      live.putAway();
    },
  };
}
