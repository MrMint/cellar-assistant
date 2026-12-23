"use client";

import { useEffect, useRef, useState } from "react";
import { type Client, useClient } from "urql";
import {
  type BatchAction,
  batchLeft,
  batchState,
  isBatchMoving,
} from "@/components/batch/batch-words";
import {
  BATCH_POLL_MS,
  useBatchPolling,
} from "@/components/batch/useBatchPolling";
import { type LastBatch, useLastBatch } from "@/components/batch/useLastBatch";
import { useBackgroundRefresh } from "@/hooks/useBackgroundRefresh";
import { useReread } from "@/hooks/useReread";
import {
  type BottleBatch,
  BottleBatchQuery,
  finishBottles,
  moveBottles,
  putBackBottles,
  toBatch,
} from "@/lib/api/batch";
import { graphql } from "@/lib/api/graphql";
import { type ApiFailure, SIGNED_OUT_MESSAGE } from "@/lib/api/result";
import { feedback } from "@/lib/feedback";
import type { Pick } from "./picks";
import { type BatchEntry, readEntries } from "./read-entries";
import type { Picks } from "./usePicks";
import type { PutBack } from "./usePutBack";

export type SelectAction = "MOVE" | "FINISH" | "PUT_BACK";
export type MoveTarget = {
  id: string;
  /** Null for the one just made: its name isn't known until the answer. */
  name: string | null;
};

/** The most one act takes (`lib/api/batch.ts`). */
export const MOST_BOTTLES = 5_000;

/** Longer than this and it says it is moving (Select-phone, "Under about a second"). */
const SAY_AFTER_MS = 1_000;

/** The batches a list says something about: what puts bottles in or out. */
const LINE_ACTIONS = [
  "MOVE",
  "FINISH",
  "PUT_BACK",
  "CONFIRM_DRAFTS",
  "IMPORT",
] as const satisfies readonly BatchAction[];

export type SelectAct = {
  action: SelectAction;
  /** One id for one tap; the same again is the same batch. */
  batchId: string;
  picks: readonly Pick[];
  to: MoveTarget | null;
  /**
   * On the wire; its answer lost, and what became of it not known yet;
   * refused; or taken by the server.
   */
  phase: "sending" | "lost" | "refused" | "in";
  /** Why it was refused, where there is more to say than that it was. */
  why?: string;
};

/** What "Try again" does: it goes by what is ticked now. */
export type Again = {
  /** The same bottles: the same batch once more, so none is done twice. */
  same: boolean;
  /** The ticked bottles it takes; the ones that went are never in it. */
  picks: readonly Pick[];
};

export type SelectActs = {
  /** The line on this list: this screen's own act, or an earlier one. */
  last: LastBatch;
  act: SelectAct | null;
  /** The batch of this screen's own act, once the server has it. */
  own: BottleBatch | null;
  /** This screen's act is under way: nothing else can be tapped. */
  moving: boolean;
  /** … and for long enough to say so. */
  slow: boolean;
  /** It ended early, and which bottles went is still being asked. */
  sorting: boolean;
  /** How many of its bottles no longer exist. */
  gone: number;
  again: Again | null;
  run: (action: SelectAction, picks: readonly Pick[], to?: MoveTarget) => void;
  /** Does what `again` says. */
  retry: () => void;
  /** Puts the line of a refused act away. */
  dismiss: () => void;
};

const alreadyThere = (act: SelectAct): readonly string[] =>
  act.picks
    .filter((p) => act.to !== null && p.cellarId === act.to.id)
    .map((p) => p.id);

/** How many of an act's bottles have to go anywhere at all. */
export const actCount = (act: SelectAct): number =>
  act.picks.length - alreadyThere(act).length;

const sameBottles = (
  picks: readonly Pick[],
  ids: ReadonlySet<string>,
): boolean => picks.length === ids.size && picks.every((p) => ids.has(p.id));

const idsOf = (picks: readonly Pick[]): ReadonlySet<string> =>
  new Set(picks.map((p) => p.id));

/** The ones an action has something to do for. */
export const takes = (
  action: SelectAction,
  picks: readonly Pick[],
): readonly Pick[] =>
  action === "MOVE"
    ? picks
    : picks.filter((p) => p.finished === (action === "PUT_BACK"));

/**
 * Whether a failed write says nothing of what the server did: no answer came,
 * or it broke on the way. Anything else is its no, and then nothing changed.
 */
const isLost = ({ code, reason }: ApiFailure): boolean =>
  reason !== "SIGNED_OUT" && (code === "TRANSPORT" || code === "UNKNOWN");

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

type BatchSplit = {
  /** Done with: they went, or there was nothing to do for them. */
  went: ReadonlySet<string>;
  /** Failed because they no longer exist (or are no longer yours). */
  gone: ReadonlySet<string>;
};

/** What became of the bottles of a batch that ended early; null: not read. */
async function readSplit(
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

/** What became of an act whose answer was lost. */
type Became = "in" | "none" | "unknown";

type Rest = {
  /** The end it speaks of (`ended`). */
  of: string;
  /** The ones that can still go. */
  left: ReadonlySet<string>;
  gone: number;
};

/**
 * Select's acts: Move, Finish and Put back, each one batch on the server
 * however many bottles are ticked, and what becomes of the ticks. A bottle
 * that went loses its tick; what a Stop or a failure left keeps it.
 */
export function useSelectActs({
  cellarId,
  picks,
  setOnly,
  putBack,
}: {
  cellarId: string | null;
  picks: Picks;
  /** What an act left undone: the list shows only these (`stopped`). */
  setOnly: (ids: ReadonlySet<string> | null) => void;
  /** Told what was put back, and what its Undo finished again. */
  putBack: { add: PutBack["add"]; drop: PutBack["drop"] };
}): SelectActs {
  const client = useClient();
  const refresh = useBackgroundRefresh();
  const last = useLastBatch({
    cellarId: cellarId ?? undefined,
    actions: LINE_ACTIONS,
  });
  const [act, setAct] = useState<SelectAct | null>(null);
  const [slow, setSlow] = useState(false);
  const { add: addBack, drop: dropBack } = putBack;
  const [rest, setRest] = useState<Rest | null>(null);

  const mine =
    act !== null && act.phase === "in" && last.batch?.id === act.batchId
      ? last.batch
      : null;
  const state = mine === null ? null : batchState(mine);
  const moving = act?.phase === "sending" || state === "running";

  useEffect(() => {
    if (!moving) {
      setSlow(false);
      return;
    }
    const timer = setTimeout(() => setSlow(true), SAY_AFTER_MS);
    return () => clearTimeout(timer);
  }, [moving]);

  // An answer to an act sent again meanwhile is not that act's.
  const turn = useRef(0);
  const ask = useReread(BottleBatchQuery, { id: act?.batchId ?? "" });

  const refuse = (next: SelectAct, why?: string) =>
    setAct({ ...next, phase: "refused", why });
  const land = (next: SelectAct, batch: BottleBatch) => {
    setAct({ ...next, phase: "in" });
    last.follow(batch);
    // One the server is still at is refreshed for when it ends.
    if (!isBatchMoving(batch.status)) refresh();
  };
  /** Asks the server what became of an act whose answer was lost. */
  const settle = async (lost: SelectAct): Promise<Became> => {
    const of = turn.current;
    const answer = await ask();
    if (turn.current !== of) return "unknown";
    if (answer === undefined) {
      setAct({ ...lost, phase: "lost" });
      return "unknown";
    }
    const { bottleBatch } = answer;
    // Still collecting: its last page never came, so it has not begun.
    if (bottleBatch === null || bottleBatch.status === "COLLECTING") {
      refuse(lost);
      return "none";
    }
    land(lost, toBatch(bottleBatch));
    return "in";
  };
  useBatchPolling(undefined, {
    open: act?.phase === "lost",
    ask: () => {
      if (act?.phase === "lost") void settle(act);
    },
    onSettled: () => {},
  });

  const send = async (next: SelectAct) => {
    turn.current += 1;
    setAct({ ...next, phase: "sending" });
    const input = {
      batchId: next.batchId,
      bottleIds: next.picks.map((p) => p.id),
    };
    const result =
      next.action === "MOVE"
        ? await moveBottles(client, { ...input, cellarId: next.to?.id ?? "" })
        : next.action === "FINISH"
          ? await finishBottles(client, input)
          : await putBackBottles(client, input);
    if (result.ok) {
      land(next, result.data);
      return;
    }
    if (isLost(result.error)) {
      if ((await settle(next)) === "in") return;
    } else {
      refuse(
        next,
        result.error.reason === "SIGNED_OUT" ? SIGNED_OUT_MESSAGE : undefined,
      );
    }
    feedback("refuse");
  };

  // What became of it: the bottles that went are unticked, the rest stay.
  const ended =
    act === null || mine === null || state === null || state === "running"
      ? null
      : `${act.batchId}:${state}:${mine.bottlesDone}`;
  const handled = useRef<string | null>(null);
  const now = useRef({ act, state, picks, mine });
  now.current = { act, state, picks, mine };
  useEffect(() => {
    // Going on after a failure may end just as it did.
    if (ended === null) handled.current = null;
    if (ended === null || handled.current === ended) return;
    handled.current = ended;
    const { act: done, state: how, picks: ticked, mine: batch } = now.current;
    if (done === null || batch === null) return;
    if (how === "done") {
      setOnly(null);
      if (done.action === "PUT_BACK") addBack(done.picks);
      ticked.untick(done.picks.map((p) => p.id));
      return;
    }
    if (how === "undone") dropBack(done.picks);
    if (how !== "stopped" && how !== "failed") return;
    let live = true;
    const read = async () => {
      for (;;) {
        const split = await readSplit(client, batch, () => live);
        if (!live) return;
        if (split === null) {
          await new Promise((resolve) => setTimeout(resolve, BATCH_POLL_MS));
          if (!live) return;
          continue;
        }
        const off = new Set([
          ...split.went,
          ...split.gone,
          ...alreadyThere(done),
        ]);
        const left = idsOf(done.picks.filter((p) => !off.has(p.id)));
        setRest({ of: ended, left, gone: split.gone.size });
        if (done.action === "PUT_BACK")
          addBack(done.picks.filter((p) => split.went.has(p.id)));
        const { picks: ticks } = now.current;
        if (!ticks.selecting) return;
        ticks.untick(off);
        setOnly(left.size === 0 ? null : left);
        return;
      }
    };
    void read();
    return () => {
      live = false;
      // Not told yet, so the next run of this asks again.
      if (handled.current === ended) handled.current = null;
    };
  }, [ended, client, setOnly, addBack, dropBack]);

  // Selecting over: the next time starts with the whole list, and a refused
  // act has no bottles left to try.
  useEffect(() => {
    if (picks.selecting) return;
    setOnly(null);
    setAct((held) => (held?.phase === "refused" ? null : held));
  }, [picks.selecting, setOnly]);

  const known = rest !== null && rest.of === ended ? rest : null;
  const stuck =
    mine !== null &&
    state === "failed" &&
    known !== null &&
    known.gone > 0 &&
    known.gone >= batchLeft(mine);
  const own = mine !== null && stuck ? { ...mine, stuck: true } : mine;

  const againIds =
    act === null
      ? null
      : act.phase === "refused" || act.phase === "lost"
        ? idsOf(act.picks)
        : state === "failed"
          ? (known?.left ?? null)
          : null;
  const ticked = act === null ? [] : takes(act.action, picks.picked);
  const again: Again | null =
    act === null || againIds === null
      ? null
      : !picks.selecting || sameBottles(ticked, againIds)
        ? { same: true, picks: act.picks }
        : { same: false, picks: ticked };

  const begin = async (
    action: SelectAction,
    chosen: readonly Pick[],
    to: MoveTarget | null,
  ) => {
    if (moving || chosen.length === 0 || chosen.length > MOST_BOTTLES) return;
    if (act !== null && (act.phase === "refused" || act.phase === "lost")) {
      if (
        act.action === action &&
        act.to?.id === to?.id &&
        sameBottles(chosen, idsOf(act.picks))
      ) {
        await send(act);
        return;
      }
      // Other bottles, while nobody knows if the first ones went: that first.
      if (act.phase === "lost") {
        turn.current += 1;
        setAct({ ...act, phase: "sending" });
        if ((await settle(act)) !== "none") return;
      }
    }
    await send({
      action,
      batchId: crypto.randomUUID(),
      picks: chosen,
      to,
      phase: "sending",
    });
  };

  return {
    last,
    act,
    own,
    moving,
    slow: slow && moving,
    sorting:
      (state === "stopped" || state === "failed") &&
      known === null &&
      picks.selecting,
    gone: known?.gone ?? 0,
    again,
    run: (action, chosen, to) => void begin(action, chosen, to ?? null),
    retry: () => {
      if (act === null || again === null || moving) return;
      if (!again.same) void begin(act.action, again.picks, act.to);
      else if (act.phase === "in") void last.resume();
      else void send(act);
    },
    dismiss: () => setAct(null),
  };
}
