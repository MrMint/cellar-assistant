"use client";

import type { VariablesOf } from "gql.tada";
import { useEffect, useMemo, useRef, useState } from "react";
import { type Client, useClient } from "urql";
import { notify } from "@/components/app/notify";
import {
  type BatchState,
  batchState,
  isBatchMoving,
} from "@/components/batch/batch-words";
import { BATCH_POLL_MS } from "@/components/batch/useBatchPolling";
import {
  type LastBatch,
  useLastBatch,
  useStoppedBatch,
} from "@/components/batch/useLastBatch";
import { sayUnsavedOfMany } from "@/components/capture/which-one/unsaved";
import { useReread } from "@/hooks/useReread";
import {
  BatchEntriesQuery,
  type BatchResult,
  type BottleBatch,
  BottleBatchQuery,
  confirmDrafts,
  IDS_PER_CALL,
  LastBatchQuery,
  setDrafts,
  toBatch,
  undoBatch,
} from "@/lib/api/batch";
import {
  SIGNED_OUT_MESSAGE,
  signInAgain,
  unwrapResult,
} from "@/lib/api/result";
import {
  ToFinishDraftsQuery,
  type ToFinishSummary,
  ToFinishSummaryQuery,
  toSummary,
} from "@/lib/api/to-finish";
import {
  chosenCount,
  drinks,
  FINISH_BATCHES,
  groupReady,
  type NeedChip,
  type ReadyCount,
  type ReadyGroup,
  setWords,
  takesKind,
} from "./finish-many";
import type { FinishManyLoad, LoadedDraft } from "./load";
import { draftOf } from "./needs";
import type { Answer } from "./PickSheets";
import type { AddNote } from "./ReadyPanel";
import { readUnsavedOfMany } from "./unsaved-of-many";
import {
  asItStands,
  nothingLeft,
  type Refused,
  useRefused,
} from "./useRefused";

const FRESH = { requestPolicy: "network-only" } as const;
const PAGE = 100;
/** As `useLastBatch` asks it: what comes back reaches it too. */
const LAST = { cellarId: null, actions: [...FINISH_BATCHES] };
/** Two minutes: after that the page's next read says how it went. */
const POLLS = 60;
const NOTHING_ADDED = "Nothing was added.";

/** Every draft the filter lists, page by page; null when a page failed. */
const readAll = async (
  client: Client,
  filter: { ready?: boolean; needs?: NeedChip["needs"] },
): Promise<LoadedDraft[] | null> => {
  const all = new Map<string, LoadedDraft>();
  let after: string | null = null;
  do {
    const answer: Awaited<ReturnType<typeof readPage>> = await readPage(
      client,
      filter,
      after,
    );
    if (answer === null) return null;
    for (const draft of answer.drafts) all.set(draft.id, draft);
    after = answer.next;
  } while (after !== null);
  return [...all.values()];
};

const readPage = async (
  client: Client,
  { ready, needs }: { ready?: boolean; needs?: NeedChip["needs"] },
  after: string | null,
) => {
  const { data } = await client
    .query(
      ToFinishDraftsQuery,
      {
        ...(ready === undefined ? {} : { ready }),
        ...(needs === undefined ? {} : { needs: [...needs] }),
        first: PAGE,
        after,
      },
      FRESH,
    )
    .toPromise();
  const page = unwrapResult(data?.toFinish, "ToFinishConnection");
  if (!page.ok) return null;
  const { edges, pageInfo } = page.data;
  return {
    drafts: edges.map(({ node }) => draftOf(node)),
    next: pageInfo.hasNextPage ? (pageInfo.endCursor ?? null) : null,
  };
};

/** What a stopped Add has left, as its drafts are now. */
type Waiting = {
  /** The ones that are still ready. */
  readonly ready: readonly LoadedDraft[];
  /** Those added, deleted or no longer ready since. */
  readonly gone: { readonly drinks: number; readonly bottles: number };
};

const readWaiting = async (
  client: Client,
  id: string,
): Promise<Waiting | null> => {
  const left = new Map<string, number>();
  let after: string | null = null;
  do {
    const answer: Awaited<ReturnType<typeof readEntries>> = await readEntries(
      client,
      { id, status: ["PENDING"], first: PAGE, after },
    );
    if (answer === null) return null;
    for (const { status, draftId, bottles } of answer.entries) {
      if (status === "PENDING" && draftId !== null) left.set(draftId, bottles);
    }
    after = answer.next;
  } while (after !== null);
  if (left.size === 0) return null;
  const drafts = await readAll(client, { ready: true });
  if (drafts === null) return null;
  const ready = drafts.filter((draft) => left.has(draft.id));
  for (const draft of ready) left.delete(draft.id);
  return {
    ready,
    gone: {
      drinks: left.size,
      bottles: [...left.values()].reduce((sum, n) => sum + n, 0),
    },
  };
};

/** One page of what became of a batch's bottles; null when it failed. */
const readEntries = async (
  client: Client,
  page: VariablesOf<typeof BatchEntriesQuery>,
) => {
  const { data } = await client
    .query(BatchEntriesQuery, page, FRESH)
    .toPromise();
  const entries = data?.bottleBatch?.entries;
  if (entries == null) return null;
  const { edges, pageInfo, totalCount } = entries;
  return {
    entries: edges.map(({ node }) => node),
    total: totalCount ?? 0,
    next: pageInfo.hasNextPage ? (pageInfo.endCursor ?? null) : null,
  };
};

/** R-463 (LB28): said once for the run, and only where something was lost. */
const sayRunUnsaved = async (
  client: Client,
  id: string,
  told: Set<string>,
): Promise<void> => {
  const ids: string[] = [];
  let after: string | null = null;
  do {
    const answer: Awaited<ReturnType<typeof readEntries>> = await readEntries(
      client,
      { id, status: ["DONE"], first: PAGE, after },
    );
    if (answer === null) return;
    for (const { draftId } of answer.entries) {
      if (draftId !== null && !told.has(draftId)) ids.push(draftId);
    }
    after = answer.next;
  } while (after !== null);
  for (const each of ids) told.add(each);
  sayUnsavedOfMany(await readUnsavedOfMany(client, ids));
};

/** The batch without what has gone another way since it was stopped. */
const withoutGone = (batch: BottleBatch, own: Waiting | null): BottleBatch =>
  own === null
    ? batch
    : {
        ...batch,
        bottlesTotal: batch.bottlesTotal - own.gone.bottles,
        drinksTotal: batch.drinksTotal - own.gone.drinks,
      };

/**
 * R-450: which drafts a stopped Add has left, read again with the page: more
 * may be ready than those, and some of them may have gone another way. Null
 * until it is known.
 */
const useWaiting = (
  batch: BottleBatch | null,
  many: FinishManyLoad | null,
): Waiting | null => {
  const client = useClient();
  const id =
    batch !== null &&
    batch.action === "CONFIRM_DRAFTS" &&
    batchState(batch) === "stopped"
      ? batch.id
      : null;
  const [held, setHeld] = useState<{ id: string; waiting: Waiting } | null>(
    null,
  );
  const asked = useRef(0);
  // biome-ignore lint/correctness/useExhaustiveDependencies: again with each read of the page.
  useEffect(() => {
    asked.current += 1;
    if (id === null) return;
    const mine = asked.current;
    void readWaiting(client, id).then((waiting) => {
      if (asked.current === mine && waiting !== null) setHeld({ id, waiting });
    });
  }, [client, id, many]);
  return held !== null && held.id === id ? held.waiting : null;
};

/**
 * The same batch once it has stopped moving: a set is over in a page or two.
 * Not `useBatch`: a set's toast, and an Undo of several sets, go on after the
 * page has gone, where a hook hears nothing.
 */
const settled = async (
  client: Client,
  batch: BottleBatch,
): Promise<BottleBatch> => {
  let now = batch;
  for (let poll = 0; poll < POLLS && isBatchMoving(now.status); poll += 1) {
    await new Promise((done) => setTimeout(done, BATCH_POLL_MS));
    const { data } = await client
      .query(BottleBatchQuery, { id: batch.id }, FRESH)
      .toPromise();
    // A poll that failed says nothing; one that is gone is over.
    if (data?.bottleBatch === null) return now;
    if (data !== undefined) now = toBatch(data.bottleBatch);
  }
  return now;
};

/** Asked again once when no answer came: the same id writes nothing twice. */
const heard = async (
  write: () => Promise<BatchResult>,
): Promise<BatchResult> => {
  const first = await write();
  return !first.ok && first.error.code === "TRANSPORT" ? write() : first;
};

export type FinishMany = {
  readonly summary: ToFinishSummary | null;
  /** What Add says and sends: every ready one, less the ones cleared. */
  readonly chosen: ReadyCount;
  readonly photos: readonly LoadedDraft[];
  readonly showReady: boolean;
  /** What it couldn't add, by name (R-404). */
  readonly refused: Refused | null;
  /** Trying those again can change something. */
  readonly canRetry: boolean;
  /** LB26: an earlier one, stopped with some left. */
  readonly stopped: LastBatch & {
    /** Its rest is its own button's, and no other's here (LB44). */
    readonly canResume: boolean;
  };
  /** Not in yet, as a batch goes on. */
  readonly left: number | null;
  readonly batch: BottleBatch | null;
  readonly live: LastBatch;
  readonly state: BatchState | null;
  /** It was running before this page was opened. */
  readonly returned: boolean;
  /** It ended while this page was looking: the panel says it, not the line. */
  readonly watched: boolean;
  readonly adding: boolean;
  readonly note: AddNote | null;
  readonly add: () => Promise<boolean>;
  readonly groups: readonly ReadyGroup<LoadedDraft>[] | null;
  readonly groupsFailed: boolean;
  readonly readGroups: () => void;
  readonly cleared: ReadonlyMap<string, LoadedDraft>;
  readonly choose: (ids: readonly string[], chosen: boolean) => void;
  readonly chooseAll: (chosen: boolean) => void;
  readonly setting: boolean;
  readonly answer: (
    which: NeedChip | LoadedDraft,
    answer: Answer,
  ) => Promise<void>;
};

const NONE: ReadyCount = { drinks: 0, bottles: 0 };

/**
 * Finish many (P6). `many` is the page's own read, and a refresh of the page
 * reads it again: a batch that ends refreshes it by itself (`useBatch`).
 */
export function useFinishMany({
  many,
  choosing,
  cellars,
  refresh,
}: {
  many: FinishManyLoad | null;
  /** The chooser is up, so every ready draft is read. */
  choosing: boolean;
  cellars: readonly { readonly id: string; readonly name: string }[];
  refresh: () => void;
}): FinishMany {
  const client = useClient();

  // The counts: the page's, or newer ones read after a READY_CHANGED.
  const [newer, setNewer] = useState<{
    over: FinishManyLoad | null;
    summary: ToFinishSummary;
  } | null>(null);
  const summary =
    newer !== null && newer.over === many
      ? newer.summary
      : (many?.summary ?? null);

  // The newest batch there is: this page's own, or one read with the page.
  const live = useLastBatch({
    actions: FINISH_BATCHES,
    start: many?.batch ?? null,
  });
  const askLast = useReread(LastBatchQuery, LAST);
  const read = many?.batch ?? null;
  const [watched, setWatched] = useState<string | null>(null);
  // One cellar's view, and one whose counts failed, is the plain list.
  const batch = many === null && watched === null ? null : live.batch;
  const stopped = useStoppedBatch({
    actions: FINISH_BATCHES,
    start: many?.stopped ?? null,
    last: live.batch?.id ?? null,
    read: many,
  });
  const older = many === null ? null : stopped.batch;

  const [mine, setMine] = useState<string | null>(null);
  if (batch !== null && isBatchMoving(batch.status) && watched !== batch.id) {
    setWatched(batch.id);
  }
  // Left with it done here: coming back finds the line (`later`).
  useEffect(
    () => () => {
      setWatched(null);
      setMine(null);
    },
    [],
  );

  // The page's counts are older than the batch's end until they are read again.
  const status = batch === null ? null : `${batch.id} ${batch.status}`;
  const [end, setEnd] = useState<{
    status: string | null;
    before: FinishManyLoad | null;
  }>({
    status,
    // R-405: over already here, but running when the page was read.
    before:
      batch !== null && read?.id === batch.id && read.status !== batch.status
        ? many
        : null,
  });
  if (end.status !== status) {
    setEnd({
      status,
      // Put away: nothing went in, so counts that were current still are.
      before: status === null && end.before !== many ? null : many,
    });
  }
  const current = end.status === status && end.before !== many;

  // An end `useBatch` never saw coming is one it does not refresh for: over
  // before it was asked for, or in the write's own answer.
  const sawMoving = useRef<string | null>(null);
  /** The drafts of this page's runs that were looked at (R-463). */
  const told = useRef(new Set<string>());
  // biome-ignore lint/correctness/useExhaustiveDependencies: once for each end.
  useEffect(() => {
    if (batch === null) return;
    if (isBatchMoving(batch.status)) sawMoving.current = batch.id;
    else {
      if (!current && sawMoving.current !== batch.id) refresh();
      if (
        batch.action === "CONFIRM_DRAFTS" &&
        batch.status !== "UNDONE" &&
        (sawMoving.current === batch.id || mine === batch.id)
      ) {
        void sayRunUnsaved(client, batch.id, told.current).catch(() => {});
      }
    }
  }, [status]);

  // Only a confirm's drinks are drafts here; an import's rows never were.
  const confirming = batch !== null && batch.action === "CONFIRM_DRAFTS";
  const moving = batch !== null && isBatchMoving(batch.status);
  const refused = useRefused(batch, many);
  const own = useWaiting(batch, many);
  // What it has left may have gone in some other way since: that is not
  // offered again, nor called a failure (R-404, R-405).
  const view =
    batch === null
      ? null
      : confirming &&
          batch.status === "STOPPED" &&
          current &&
          (summary?.readyDrinks === 0 || own?.ready.length === 0) &&
          (refused?.drafts.length ?? 0) === 0
        ? nothingLeft(batch)
        : withoutGone(asItStands(batch, refused), own);
  const state = view === null ? null : batchState(view);
  const rest =
    !confirming ||
    view === null ||
    state === "undone" ||
    (state === "done" && refused === null)
      ? 0
      : view.drinksTotal - view.drinksDone;
  // Of those, the ones it couldn't add that are ready all the same: only its
  // own Try again adds them. One that needs something isn't ready.
  const retried =
    refused === null
      ? rest - (own?.ready.length ?? 0)
      : refused.drafts.filter(({ need }) => need == null).length + refused.more;
  // A stopped confirm's rest is ready too, and its own button's. Which ones
  // they are has to be known before the others are offered (R-450).
  const waiting =
    state !== "stopped"
      ? 0
      : (own?.ready.length ??
        (refused === null
          ? rest
          : rest - refused.drafts.length - refused.more));

  // LB44: a drink is one button's. The last batch's come first; an earlier
  // stopped Add offers its rest only when none of it is among those, for its
  // button takes all of it; every other ready one is Add's.
  const others = [
    ...(own?.ready ?? []),
    ...(refused?.drafts ?? []).filter(({ need }) => need == null),
  ];
  const olderStopped =
    older !== null &&
    older.action === "CONFIRM_DRAFTS" &&
    batchState(older) === "stopped";
  const olderOwn = useWaiting(older, many);
  const olderShared =
    olderOwn?.ready.some(({ id }) => others.some((each) => each.id === id)) ??
    false;
  const olderOffers =
    olderStopped && !olderShared ? (olderOwn?.ready ?? []) : [];
  const offered = [...others, ...olderOffers];
  // R-521: its button counts what it has left, as the last one's does.
  const olderView =
    older === null
      ? null
      : olderStopped && olderOwn?.ready.length === 0
        ? nothingLeft(older)
        : withoutGone(older, olderOwn);
  // It goes on, or has: what is ready is read again when it ends.
  const olderMoved =
    older?.action === "CONFIRM_DRAFTS" &&
    (isBatchMoving(older.status) ||
      (many?.stopped?.id === older.id && many.stopped.status !== older.status));
  const showReady =
    summary !== null &&
    !moving &&
    current &&
    !olderMoved &&
    (waiting <= 0 || own !== null) &&
    (!olderStopped || olderOwn !== null) &&
    summary.readyDrinks > retried + waiting + olderOffers.length;

  const before = read !== null && read.id === batch?.id ? read.drinksDone : 0;
  const left =
    summary === null
      ? null
      : Math.max(
          0,
          summary.total -
            // Counted out already once the page has been read again.
            (confirming && (moving || !current) && state !== "undone"
              ? Math.max(0, batch.drinksDone - before)
              : 0),
        );

  /* The chooser. */
  const [cleared, setCleared] = useState<ReadonlyMap<string, LoadedDraft>>(
    new Map(),
  );
  // Those another button here takes start out of this one, which would only be
  // refused them again (R-450, R-451, R-520).
  const othersKey = offered.map(({ id }) => id).join();
  const [leftOut, setLeftOut] = useState("");
  if (leftOut !== othersKey) {
    const before = new Set(leftOut.split(","));
    setLeftOut(othersKey);
    setCleared((now) => {
      const next = new Map([...now].filter(([id]) => !before.has(id)));
      for (const draft of offered) {
        // One put back in by hand stays in.
        if (!before.has(draft.id) || now.has(draft.id))
          next.set(draft.id, draft);
      }
      return next;
    });
  }
  const [ready, setReady] = useState<readonly LoadedDraft[] | null>(null);
  const [groupsFailed, setGroupsFailed] = useState(false);
  const asked = useRef(0);
  const readGroups = () => {
    asked.current += 1;
    const mineIs = asked.current;
    setGroupsFailed(false);
    void readAll(client, { ready: true }).then((drafts) => {
      if (asked.current !== mineIs) return;
      if (drafts === null) {
        setGroupsFailed(true);
        return;
      }
      setReady(drafts);
      // One finished or changed since isn't ready, so it isn't left out.
      setCleared((now) => {
        const kept = drafts.filter(({ id }) => now.has(id));
        return new Map(kept.map((draft) => [draft.id, draft]));
      });
    });
  };
  const wanted = choosing && showReady;
  // biome-ignore lint/correctness/useExhaustiveDependencies: opened, or the counts were read again.
  useEffect(() => {
    if (wanted) readGroups();
  }, [wanted, summary]);
  const names = useMemo(
    () => [
      ...(summary?.cellars ?? []).flatMap(({ cellar }) =>
        cellar === null ? [] : [cellar],
      ),
      ...cellars,
    ],
    [summary, cellars],
  );
  const groups = useMemo(
    () => (ready === null ? null : groupReady(ready, names)),
    [ready, names],
  );
  const choose = (ids: readonly string[], chosen: boolean) =>
    setCleared((now) => {
      const next = new Map(now);
      for (const id of ids) {
        if (chosen) {
          next.delete(id);
          continue;
        }
        const draft = ready?.find((each) => each.id === id);
        if (draft !== undefined) next.set(id, draft);
      }
      return next;
    });
  const chooseAll = (chosen: boolean) =>
    choose(
      (ready ?? []).map(({ id }) => id),
      chosen,
    );
  const chosen =
    summary === null
      ? NONE
      : chosenCount(summary, [...cleared.values()], ready ?? many?.ready ?? []);

  /* Add. */
  const [adding, setAdding] = useState(false);
  const [note, setNote] = useState<AddNote | null>(null);
  /** The tap whose answer never came: sent again, it is the same batch. */
  const unheard = useRef<{ batchId: string; said: string } | null>(null);
  const start = (started: BottleBatch) => {
    unheard.current = null;
    setMine(started.id);
    setWatched(started.id);
    live.follow(started);
    // None is left out yet, so an earlier one's rest is again (R-546).
    setCleared(new Map());
    setLeftOut("");
    setNote(null);
  };
  const lastBatch = async (): Promise<BottleBatch | null> => {
    const last = (await askLast())?.me?.lastBatch ?? null;
    return last === null ? null : toBatch(last);
  };
  const add = async (): Promise<boolean> => {
    if (adding || summary === null || chosen.drinks === 0) return false;
    const input = {
      expectedDrinks: chosen.drinks,
      expectedBottles: chosen.bottles,
      ...(cleared.size === 0 ? {} : { except: [...cleared.keys()] }),
    };
    const said = JSON.stringify(input);
    const batchId =
      unheard.current?.said === said
        ? unheard.current.batchId
        : crypto.randomUUID();
    setAdding(true);
    setNote(null);
    try {
      const result = await confirmDrafts(client, { batchId, ...input });
      if (result.ok) {
        start(result.data);
        return true;
      }
      const { code, reason } = result.error;
      if (code === "TRANSPORT") {
        unheard.current = { batchId, said };
        const last = await lastBatch();
        if (last?.id === batchId) {
          start(last);
          return true;
        }
        setNote({ words: "Couldn’t add them. Try again.", tone: "error" });
        return false;
      }
      unheard.current = null;
      if (reason === "READY_CHANGED") {
        const { data } = await client
          .query(ToFinishSummaryQuery, {}, FRESH)
          .toPromise();
        if (data !== undefined) {
          setNewer({ over: many, summary: toSummary(data.toFinishSummary) });
        }
        setNote({
          words: `${NOTHING_ADDED} What is ready changed, so check it and add again.`,
          tone: "changed",
        });
        refresh();
        return false;
      }
      if (reason === "BATCH_RUNNING") {
        const last = await lastBatch();
        if (last !== null && isBatchMoving(last.status)) {
          live.follow(last);
          notify(`${NOTHING_ADDED} These are still going in.`);
          return true;
        }
        setNote({
          words: `${NOTHING_ADDED} Another change is still running. Try again when it’s done.`,
          tone: "error",
        });
        return false;
      }
      if (reason === "SIGNED_OUT") {
        notify(SIGNED_OUT_MESSAGE, {
          tone: "error",
          ...signInAgain(SIGNED_OUT_MESSAGE),
        });
        return false;
      }
      setNote({ words: `${NOTHING_ADDED} Try again.`, tone: "error" });
      return false;
    } finally {
      setAdding(false);
    }
  };

  /* One answer for many. */
  const [setting, setSetting] = useState(false);
  const undoSet = async (ids: readonly string[], words: string) => {
    let stayed = 0;
    setSetting(true);
    // The last set first, as they were made.
    for (const id of ids.toReversed()) {
      const undone = await heard(() => undoBatch(client, id));
      if (!undone.ok) {
        setSetting(false);
        refresh();
        notify("Couldn’t undo all of it", {
          tone: "error",
          ...(undone.error.code === "TRANSPORT"
            ? {
                actionLabel: "Try again",
                undo: () =>
                  void undoSet(ids.slice(0, ids.indexOf(id) + 1), words),
              }
            : {}),
        });
        return;
      }
      await settled(client, undone.data);
      const left = await readEntries(client, {
        id,
        status: ["STAYED"],
        first: 1,
      });
      stayed += left?.total ?? 0;
    }
    setSetting(false);
    refresh();
    if (stayed > 0) {
      notify(
        `${drinks(stayed)} changed since, so ${stayed === 1 ? "it stays" : "they stay"} as ${stayed === 1 ? "it is" : "they are"}`,
      );
    }
  };
  type Job = { readonly batchId: string; readonly draftIds: string[] };
  const run = async (
    jobs: readonly Job[],
    total: number,
    { set, words }: Answer,
  ) => {
    setSetting(true);
    let done = 0;
    const made: string[] = [];
    let failed = false;
    for (const job of jobs) {
      const result = await heard(() => setDrafts(client, { ...job, ...set }));
      if (!result.ok) {
        failed = true;
        break;
      }
      done += (await settled(client, result.data)).drinksDone;
      made.push(job.batchId);
    }
    setSetting(false);
    refresh();
    if (failed) {
      notify(
        done === 0
          ? "Not saved. Try again."
          : `${setWords(done, done, words)}. The rest isn’t saved.`,
        {
          tone: "error",
          actionLabel: "Try again",
          // The same ids: what is in already is not written twice.
          undo: () => void run(jobs, total, { set, words }),
        },
      );
      return;
    }
    notify(
      setWords(done, total, words),
      done > 0 ? { undo: () => void undoSet(made, words) } : {},
    );
  };
  const answer = async (which: NeedChip | LoadedDraft, given: Answer) => {
    if (setting) return;
    setSetting(true);
    const all =
      "needs" in which
        ? await readAll(client, { needs: which.needs })
        : [which];
    if (all === null) {
      setSetting(false);
      notify("Not saved. Check your connection and try again.", {
        tone: "error",
      });
      return;
    }
    const kind = given.set.kind?.itemType;
    const ids = (kind === undefined ? all : takesKind(all, kind)).map(
      ({ id }) => id,
    );
    const jobs: Job[] = [];
    for (let from = 0; from < ids.length; from += IDS_PER_CALL) {
      jobs.push({
        batchId: crypto.randomUUID(),
        draftIds: ids.slice(from, from + IDS_PER_CALL),
      });
    }
    await run(jobs, all.length, given);
  };

  return {
    summary,
    chosen,
    photos: many?.ready ?? [],
    showReady,
    left,
    batch: view,
    refused,
    canRetry: refused === null || waiting > 0 || retried > 0,
    stopped: { ...stopped, batch: olderView, canResume: !olderShared },
    live,
    state,
    returned: batch !== null && mine !== batch.id,
    watched: batch !== null && watched === batch.id,
    adding,
    note,
    add,
    groups,
    groupsFailed,
    readGroups,
    cleared,
    choose,
    chooseAll,
    setting,
    answer,
  };
}
