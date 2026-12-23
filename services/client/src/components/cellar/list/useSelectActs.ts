"use client";

import { useEffect, useRef, useState } from "react";
import { useClient } from "urql";
import {
  type BatchAction,
  batchState,
  isBatchMoving,
} from "@/components/batch/batch-words";
import { type LastBatch, useLastBatch } from "@/components/batch/useLastBatch";
import { useBackgroundRefresh } from "@/hooks/useBackgroundRefresh";
import {
  type BottleBatch,
  finishBottles,
  moveBottles,
  putBackBottles,
} from "@/lib/api/batch";
import { graphql } from "@/lib/api/graphql";
import { feedback } from "@/lib/feedback";
import type { Pick } from "./picks";
import type { Picks } from "./usePicks";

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

export type SelectAct = {
  action: SelectAction;
  /** One id for one tap; the same again is the same batch. */
  batchId: string;
  picks: readonly Pick[];
  to: MoveTarget | null;
  /** On the wire, refused, or taken by the server. */
  phase: "sending" | "refused" | "in";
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
  /** Finished bottles this screen has just put back: not in the diary. */
  putBack: ReadonlySet<string> | null;
  run: (action: SelectAction, picks: readonly Pick[], to?: MoveTarget) => void;
  /** The refused act once more, with its own id. */
  retry: () => void;
};

const alreadyThere = (act: SelectAct): ReadonlySet<string> =>
  new Set(
    act.picks
      .filter((p) => act.to !== null && p.cellarId === act.to.id)
      .map((p) => p.id),
  );

/** How many of an act's bottles have to go anywhere at all. */
export const actCount = (act: SelectAct): number =>
  act.picks.length - alreadyThere(act).size;

const sameAct = (
  act: SelectAct,
  action: SelectAction,
  picks: readonly Pick[],
  to: MoveTarget | null,
): boolean =>
  act.action === action &&
  act.to?.id === to?.id &&
  act.picks.length === picks.length &&
  act.picks.every((p, i) => p.id === picks[i]?.id);

/**
 * Select's acts: Move, Finish and Put back, each one batch on the server
 * however many bottles are ticked, and what becomes of the ticks. A bottle
 * that went loses its tick; what a Stop or a failure left keeps it.
 */
export function useSelectActs({
  cellarId,
  picks,
  setOnly,
}: {
  cellarId: string | null;
  picks: Picks;
  /** What an act left undone: the list shows only these (`stopped`). */
  setOnly: (ids: ReadonlySet<string> | null) => void;
}): SelectActs {
  const client = useClient();
  const refresh = useBackgroundRefresh();
  const last = useLastBatch({
    cellarId: cellarId ?? undefined,
    actions: LINE_ACTIONS,
  });
  const [act, setAct] = useState<SelectAct | null>(null);
  const [putBack, setPutBack] = useState<ReadonlySet<string> | null>(null);
  const [slow, setSlow] = useState(false);

  const own =
    act !== null && act.phase === "in" && last.batch?.id === act.batchId
      ? last.batch
      : null;
  const state = own === null ? null : batchState(own);
  const moving = act?.phase === "sending" || state === "running";

  useEffect(() => {
    if (!moving) {
      setSlow(false);
      return;
    }
    const timer = setTimeout(() => setSlow(true), SAY_AFTER_MS);
    return () => clearTimeout(timer);
  }, [moving]);

  const send = async (next: SelectAct) => {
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
    if (!result.ok) {
      feedback("refuse");
      setAct({ ...next, phase: "refused" });
      return;
    }
    setAct({ ...next, phase: "in" });
    last.follow(result.data);
    // One the server is still at is refreshed for when it ends.
    if (!isBatchMoving(result.data.status)) refresh();
  };

  // What became of it: the bottles that went are unticked, the rest stay.
  const ended =
    act === null || own === null || state === null || state === "running"
      ? null
      : `${act.batchId}:${state}:${own.bottlesDone}`;
  const handled = useRef<string | null>(null);
  const now = useRef({ act, state, picks });
  now.current = { act, state, picks };
  useEffect(() => {
    if (ended === null || handled.current === ended) return;
    handled.current = ended;
    const { act: done, state: how, picks: ticked } = now.current;
    if (done === null) return;
    if (how === "done") {
      setOnly(null);
      if (done.action === "PUT_BACK") {
        setPutBack(
          (held) => new Set([...(held ?? []), ...done.picks.map((p) => p.id)]),
        );
      }
      ticked.untick(done.picks.map((p) => p.id));
      return;
    }
    if (how === "undone") setPutBack(null);
    if (how !== "stopped" && how !== "failed") return;
    if (!ticked.selecting) return;
    let live = true;
    void client
      .query(
        SelectBatchBottlesQuery,
        { id: done.batchId },
        { requestPolicy: "network-only" },
      )
      .toPromise()
      .then(({ data }) => {
        const went = data?.bottleBatch?.bottleIds;
        // Not known which: every tick stays, and the count says how many.
        if (!live || went === undefined || !now.current.picks.selecting) return;
        const gone = new Set([...went, ...alreadyThere(done)]);
        const rest = done.picks.filter((p) => !gone.has(p.id));
        now.current.picks.untick(gone);
        setOnly(rest.length === 0 ? null : new Set(rest.map((p) => p.id)));
      });
    return () => {
      live = false;
    };
  }, [ended, client, setOnly]);

  // Selecting over: the next time starts with the whole list.
  useEffect(() => {
    if (!picks.selecting) setOnly(null);
  }, [picks.selecting, setOnly]);

  return {
    last,
    act,
    own,
    moving,
    slow: slow && moving,
    putBack,
    run: (action, chosen, to) => {
      if (moving || chosen.length === 0 || chosen.length > MOST_BOTTLES) return;
      const target = to ?? null;
      void send({
        action,
        batchId:
          act !== null &&
          act.phase === "refused" &&
          sameAct(act, action, chosen, target)
            ? act.batchId
            : crypto.randomUUID(),
        picks: chosen,
        to: target,
        phase: "sending",
      });
    },
    retry: () => {
      if (act !== null && act.phase === "refused") void send(act);
    },
  };
}
