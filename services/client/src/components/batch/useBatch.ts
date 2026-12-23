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
  /**
   * Null until it is known, and for one the server doesn't have (over a week
   * old). It may say more than the server did: `undoFailed`, `stuck`.
   */
  readonly batch: BottleBatch | null;
  /** Nothing is known of it yet: it is being asked for. */
  readonly loading: boolean;
  /** The act whose answer is awaited. */
  readonly busy: BatchBusy;
  /**
   * What the last act came back with, in words, and as it was. Gone once the
   * batch has moved on.
   */
  readonly problem: string | null;
  readonly failure: ApiFailure | null;
  readonly stop: () => Promise<void>;
  readonly undo: () => Promise<void>;
  /** The rest, or the failed ones: what `resumeWords` says. */
  readonly resume: () => Promise<void>;
};

export type UseBatchOptions = {
  /**
   * The batch as its write answered it: it is shown and followed from there,
   * so a first read that fails loses nothing. May come after `id`.
   */
  readonly start?: BottleBatch | null;
};

type Act = Exclude<BatchBusy, null>;

/** Another one: it has gone on, or ended again. Counting on isn't. */
const stepOf = (batch: BottleBatch): string =>
  `${batch.status} ${batch.finishedAt ?? ""}`;

type Known = {
  readonly of: string | null;
  /** The last answer taken in: an older one is not taken twice. */
  readonly seen: object | null;
  readonly batch: BottleBatch | null;
  /** The server doesn't have it. `hadStart`: nor did its write's answer count. */
  readonly gone: { readonly hadStart: boolean } | null;
  /** An act's answer was lost, so it may have moved: it is asked for. */
  readonly unsure: boolean;
  /** Its last move, as seen from here, was an undo (R-328). */
  readonly undoing: boolean;
  /** The step Undo was pressed on: any other settled one came of it. */
  readonly undoFrom: string | null;
  /** The step a retry left as it was. */
  readonly stuckAt: string | null;
};
const nothing = (of: string | null): Known => ({
  of,
  seen: null,
  batch: null,
  gone: null,
  unsure: false,
  undoing: false,
  undoFrom: null,
  stuckAt: null,
});

const take = (known: Known, batch: BottleBatch): Known => {
  const step = stepOf(batch);
  const undoing =
    batch.status === "UNDOING" ||
    (!isBatchMoving(batch.status) &&
      (known.undoing || (known.undoFrom !== null && known.undoFrom !== step)));
  return {
    ...known,
    gone: null,
    undoing,
    // It runs, so how it ends says nothing of an undo refused before.
    undoFrom: isBatchMoving(batch.status) && !undoing ? null : known.undoFrom,
    batch: {
      ...batch,
      ...(undoing && batch.status === "FAILED" ? { undoFailed: true } : {}),
      ...(known.stuckAt === step ? { stuck: true } : {}),
    },
  };
};

/**
 * One batch, live (LB17): asked for every 2 s until its end is known, and its
 * three acts. When it ends, graphcache drops the lists it touched
 * (`lib/api/batch-lists.ts`) and the server's pages are refreshed.
 *
 * `id` is the one its write was given; null is none. For the line a list
 * shows on return, use `useLastBatch`.
 */
export function useBatch(
  id: string | null,
  { start = null }: UseBatchOptions = {},
): Batch {
  const client = useClient();
  const refresh = useBackgroundRefresh();
  const variables = { id: id ?? "" };
  const [{ data, error, stale, operation }] = useQuery({
    query: BottleBatchQuery,
    variables,
    pause: id === null,
    // Coming back to it: what is held shows, and is asked for again.
    requestPolicy: "cache-and-network",
  });
  const reread = useReread(BottleBatchQuery, variables);
  const begun = start !== null && start.id === id ? start : null;

  // A poll that failed answers no data. The batch goes on all the same, so
  // the last one known stays, and is asked for again.
  const [held, setKnown] = useState<Known>(() => nothing(id));
  let known = held.of === id ? held : nothing(id);
  if (data !== undefined && data !== known.seen) {
    const fields = data.bottleBatch;
    if (fields !== null) {
      // While `id` changes, `data` may still be the last one's.
      if (fields.id === id) {
        known = { ...take(known, toBatch(fields)), seen: data };
      }
    } else if (
      // "There is none" is an answer only when the server gave it, to this id.
      error === undefined &&
      !stale &&
      operation?.variables.id === id
    ) {
      known = { ...known, seen: data, gone: { hadStart: begun !== null } };
    }
  }
  if (known !== held && (held.of !== id || known.seen !== held.seen)) {
    setKnown(known);
  }
  const change = (next: (known: Known) => Known) =>
    setKnown((now) => (now.of === id ? next(now) : now));

  // Asked for before its write had landed: the write's answer settles it.
  const gone = known.gone !== null && (known.gone.hadStart || begun === null);
  const batch = gone ? null : (known.batch ?? begun);

  const ask = async () => {
    const answer = await reread();
    if (answer === undefined) return null;
    change((now) => {
      const none = answer.bottleBatch === null;
      if (!none && !now.unsure) return now;
      return {
        ...now,
        unsure: false,
        gone: none ? { hadStart: begun !== null } : now.gone,
      };
    });
    return answer.bottleBatch;
  };
  useBatchPolling(batch?.status, {
    ask: () => void ask(),
    onSettled: refresh,
    open: id !== null && !gone && (batch === null || known.unsure),
    missed: id !== null && error !== undefined,
  });

  const [act, setAct] = useState<{
    of: string | null;
    busy: BatchBusy;
    problem: string | null;
    failure: ApiFailure | null;
    /** The step it speaks of; null while that is being read. */
    on: string | null;
  }>({ of: id, busy: null, problem: null, failure: null, on: null });
  const mine = act.of === id ? act : null;
  const speaks =
    mine !== null &&
    (mine.on === null || (batch !== null && mine.on === stepOf(batch)));

  const run = async (
    name: Act,
    write: (id: string) => Promise<BatchResult>,
  ) => {
    if (id === null || mine?.busy) return;
    const pressed = batch === null ? null : stepOf(batch);
    setAct({ of: id, busy: name, problem: null, failure: null, on: null });
    change((now) => ({
      ...now,
      undoFrom: name === "undo" ? pressed : null,
    }));
    const result = await write(id);
    if (result.ok) {
      setAct((last) => (last.of === id ? { ...last, busy: null } : last));
      const step = stepOf(result.data);
      const still = !isBatchMoving(result.data.status);
      // Only what is gone is left as it was by a retry (`resumeBatch`).
      const stuck =
        name === "resume" &&
        still &&
        step === pressed &&
        batch !== null &&
        resumeRetries(batch);
      change((now) =>
        take({ ...now, stuckAt: stuck ? step : now.stuckAt }, result.data),
      );
      // Over in one answer: no poll sees it end.
      if (still && !stuck && (batch === null || !isBatchMoving(batch.status))) {
        refresh();
      }
      return;
    }
    const refused = result.error.code === "CONFLICT";
    if (refused) change((now) => ({ ...now, undoFrom: null }));
    setAct((last) =>
      last.of === id
        ? {
            of: id,
            busy: null,
            problem: problemWords(name, result.error),
            failure: result.error,
            on: refused ? null : pressed,
          }
        : last,
    );
    if (result.error.code === "TRANSPORT") {
      change((now) => ({ ...now, unsure: true }));
    }
    // It may not be as it was drawn: show how it is. A refusal speaks of that.
    const now = await ask();
    if (refused) {
      const on = now === null ? pressed : stepOf(toBatch(now));
      setAct((last) =>
        last.failure === result.error ? { ...last, on } : last,
      );
    }
  };

  return {
    batch,
    loading: id !== null && batch === null && !gone,
    busy: mine?.busy ?? null,
    problem: speaks ? mine.problem : null,
    failure: speaks ? mine.failure : null,
    stop: () => run("stop", (batchId) => stopBatch(client, batchId)),
    undo: () => run("undo", (batchId) => undoBatch(client, batchId)),
    resume: () =>
      run("resume", (batchId) =>
        resumeBatch(client, batchId, batch !== null && resumeRetries(batch)),
      ),
  };
}
