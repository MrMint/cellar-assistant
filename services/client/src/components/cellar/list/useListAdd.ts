"use client";

import { useRef, useState } from "react";
import { useClient } from "urql";
import {
  type TierListPick,
  type Unanswered,
  useTierListActions,
} from "@/components/tier-list/actions";
import {
  TierListAsMadeQuery,
  TierListRedoQuery,
} from "@/components/tier-list/queries";
import { feedback } from "@/lib/feedback";
import { formatCount } from "./model";
import type { KindPicks } from "./picks";

/** Entries one `addTierListItems` takes. */
const ENTRIES_PER_CALL = 100;

/** What an add to a list came to: the line it leaves. */
export type ListLine = {
  title: string;
  sub: string | null;
  /** Takes the add back off the list; null when nothing went on. */
  undo: (() => void) | null;
  /** Sends what has no answer yet once more; null when there is none. */
  again: (() => void) | null;
  /** The line is about something that didn't happen. */
  failed: boolean;
};

/** A list to add to. */
export type ListTo = {
  id: string;
  name: string;
  /** Made in the same step, as this: Undo may take it away too (R-617). */
  made?: { description: string; privacy: string };
};

/** One press of Add to list, and how far it has got. */
type Add = {
  list: ListTo;
  kind: KindPicks;
  /** Each with its row's id, so a call sent again adds nothing twice. */
  entries: readonly TierListPick[];
  /** The first entry no answer has come for. */
  at: number;
  added: number;
  skipped: number;
  /** The edits it made, first to last: Undo takes them back last to first. */
  edits: number[];
  /** Some went on with an edit that can't be named: no Undo is whole. */
  unnamed: boolean;
};

/** Why an add ended early. */
type Failure = { error: string; unanswered?: Unanswered };

const pressKey = (list: ListTo, kind: KindPicks): string =>
  JSON.stringify([list.id, kind.picks.map((p) => [p.id, p.band]).sort()]);

/**
 * Select's Add to list. A list is no batch (LB5): each kind goes on a list of
 * its own, with that list's own Undo, and its line stays until the next act.
 * An answer that is lost is asked for again before anything is said, with the
 * same row ids: the list answers for those it has as it did the first time
 * (R-412).
 */
export function useListAdd({
  onAdded,
}: {
  /** The kind that went on: its ticks are done with. */
  onAdded: (kind: KindPicks) => void;
}): {
  line: ListLine | null;
  busy: boolean;
  add: (list: ListTo, kind: KindPicks) => void;
  dismiss: () => void;
} {
  const client = useClient();
  const { addItemsToTierListAction, deleteTierListAction, undoAction } =
    useTierListActions();
  const [line, setLine] = useState<ListLine | null>(null);
  const [busy, setBusy] = useState(false);
  const working = useRef(false);
  // Pressed again once its line is away, one with no answer is still itself.
  const unanswered = useRef(new Map<string, Add>());

  const begin = (): boolean => {
    if (working.current) return false;
    working.current = true;
    setBusy(true);
    return true;
  };
  const end = () => {
    working.current = false;
    setBusy(false);
  };

  const write = async (add: Add): Promise<Failure | null> => {
    while (add.at < add.entries.length) {
      const some = add.entries.slice(add.at, add.at + ENTRIES_PER_CALL);
      let result = await addItemsToTierListAction(add.list.id, some);
      if (!result.success && result.unanswered === "lost")
        result = await addItemsToTierListAction(add.list.id, some);
      if (!result.success) return result;
      add.at += some.length;
      add.added += result.added;
      add.skipped += result.skipped;
      if (result.editSeq !== null) add.edits.push(result.editSeq);
      else if (result.added > 0) add.unnamed = true;
    }
    return null;
  };

  /** Whether an edit is taken back, however the answer to that went. */
  const takeBack = async (
    list: ListTo,
    seq: number,
  ): Promise<true | Failure> => {
    let undone = await undoAction(list.id, seq);
    if (!undone.success && undone.unanswered === "lost")
      undone = await undoAction(list.id, seq);
    if (undone.success) return true;
    if (undone.moved === true) {
      const { data } = await client
        .query(
          TierListRedoQuery,
          { id: list.id },
          { requestPolicy: "network-only" },
        )
        .toPromise();
      if (
        data?.tierList.__typename === "TierList" &&
        data.tierList.editHistory?.redo?.seq === seq
      )
        return true;
    }
    return undone;
  };

  /**
   * Takes a list made for this add away, its edits undone: only while it is
   * empty, has had no other edit and still reads as it was made.
   */
  const unmake = async (list: ListTo, edits: number): Promise<boolean> => {
    if (list.made === undefined) return false;
    const { data } = await client
      .query(
        TierListAsMadeQuery,
        { id: list.id },
        { requestPolicy: "network-only" },
      )
      .toPromise();
    const now = data?.tierList;
    if (
      now?.__typename !== "TierList" ||
      now.itemCount !== 0 ||
      now.editHistory?.editCount !== edits ||
      now.name !== list.name ||
      (now.description ?? "") !== list.made.description ||
      now.privacy !== list.made.privacy
    )
      return false;
    return (await deleteTierListAction(list.id)).success;
  };

  const undo = async (
    list: ListTo,
    edits: readonly number[],
    /** How many the add made, when some are taken back already. */
    all = edits.length,
  ) => {
    if (!begin()) return;
    // One of this list's pressed again starts over: what it had is coming off.
    for (const [key, add] of Array.from(unanswered.current))
      if (add.list.id === list.id) unanswered.current.delete(key);
    let left = edits.length;
    let failure: Failure | null = null;
    for (const seq of [...edits].reverse()) {
      const undone = await takeBack(list, seq);
      if (undone !== true) {
        failure = undone;
        break;
      }
      left -= 1;
    }
    const unmade = failure === null && (await unmake(list, all));
    end();
    if (failure !== null) {
      feedback("refuse");
      const lost = failure.unanswered === "lost";
      setLine({
        title: lost ? "Couldn’t reach the server" : "Couldn’t undo that",
        sub: lost
          ? `They may still be on ${list.name}`
          : `They are still on ${list.name}`,
        undo: () => void undo(list, edits.slice(0, left), all),
        again: null,
        failed: true,
      });
      return;
    }
    feedback("undo");
    setLine({
      title: unmade ? `Deleted ${list.name}` : `Taken off ${list.name}`,
      sub: null,
      undo: null,
      again: null,
      failed: false,
    });
  };

  const run = async (add: Add) => {
    if (!begin()) return;
    const { list, kind } = add;
    const failure = await write(add);
    end();
    const { added, skipped, edits } = add;
    const undoAdd =
      edits.length === 0 || add.unnamed ? null : () => void undo(list, edits);
    const key = pressKey(list, kind);
    if (failure !== null) {
      feedback("refuse");
      const lost = failure.unanswered === "lost";
      if (failure.unanswered === undefined) unanswered.current.delete(key);
      else unanswered.current.set(key, add);
      // What did go on is said, and can be taken off again.
      setLine({
        title:
          added > 0
            ? `Added ${formatCount(added)} of ${formatCount(kind.picks.length)} to ${list.name}`
            : lost
              ? "Couldn’t reach the server"
              : "Couldn’t add them",
        sub: !lost
          ? failure.error
          : added > 0
            ? "Couldn’t reach the server for the rest"
            : `They may be on ${list.name} already`,
        // Under one that may have gone on since, no edit can be taken back.
        undo: lost ? null : undoAdd,
        again: failure.unanswered === undefined ? null : () => void run(add),
        failed: true,
      });
      return;
    }
    unanswered.current.delete(key);
    const facts = [
      ...(skipped > 0 ? [`${formatCount(skipped)} already there`] : []),
      ...(kind.unrated > 0 ? [`${formatCount(kind.unrated)} not rated`] : []),
    ];
    feedback("success");
    setLine({
      title:
        added === 0
          ? `Already on ${list.name}`
          : `Added ${formatCount(added)} to ${list.name}`,
      sub: added === 0 ? null : facts.join(" · ") || null,
      undo: undoAdd,
      again: null,
      failed: false,
    });
    onAdded(kind);
  };

  return {
    line,
    busy,
    dismiss: () => setLine(null),
    add: (list, kind) => {
      if (kind.picks.length === 0) return;
      void run(
        unanswered.current.get(pressKey(list, kind)) ?? {
          list,
          kind,
          entries: kind.picks.map((pick) => ({
            ...pick,
            tierListItemId: crypto.randomUUID(),
          })),
          at: 0,
          added: 0,
          skipped: 0,
          edits: [],
          unnamed: false,
        },
      );
    },
  };
}
