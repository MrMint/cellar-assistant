"use client";

import { useRef, useState } from "react";
import {
  type TierListPick,
  useTierListActions,
} from "@/components/tier-list/actions";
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
  /** The line is about something that didn't happen. */
  failed: boolean;
};

type Adds = {
  added: number;
  skipped: number;
  /** The edits it made, first to last: Undo takes them back last to first. */
  edits: number[];
  error: string | null;
};

/**
 * Select's Add to list. A list is no batch (LB5): each kind goes on a list of
 * its own, with that list's own Undo, and its line stays until the next act.
 */
export function useListAdd({
  onAdded,
}: {
  /** The kind that went on: its ticks are done with. */
  onAdded: (kind: KindPicks) => void;
}): {
  line: ListLine | null;
  busy: boolean;
  add: (list: { id: string; name: string }, kind: KindPicks) => void;
  dismiss: () => void;
} {
  const { addItemsToTierListAction, undoAction } = useTierListActions();
  const [line, setLine] = useState<ListLine | null>(null);
  const [busy, setBusy] = useState(false);
  const working = useRef(false);

  const write = async (
    listId: string,
    picks: readonly TierListPick[],
  ): Promise<Adds> => {
    const done: Adds = { added: 0, skipped: 0, edits: [], error: null };
    for (let at = 0; at < picks.length; at += ENTRIES_PER_CALL) {
      const result = await addItemsToTierListAction(
        listId,
        picks.slice(at, at + ENTRIES_PER_CALL),
      );
      if (!result.success) return { ...done, error: result.error };
      done.added += result.added;
      done.skipped += result.skipped;
      if (result.editSeq !== null) done.edits.push(result.editSeq);
    }
    return done;
  };

  const undo = async (
    list: { id: string; name: string },
    edits: readonly number[],
  ) => {
    if (working.current) return;
    working.current = true;
    setBusy(true);
    let left = edits.length;
    for (const seq of [...edits].reverse()) {
      const undone = await undoAction(list.id, seq);
      if (!undone.success) break;
      left -= 1;
    }
    working.current = false;
    setBusy(false);
    if (left > 0) {
      feedback("refuse");
      setLine({
        title: "Couldn’t undo that",
        sub: `They are still on ${list.name}`,
        undo: () => void undo(list, edits.slice(0, left)),
        failed: true,
      });
      return;
    }
    feedback("undo");
    setLine({
      title: `Taken off ${list.name}`,
      sub: null,
      undo: null,
      failed: false,
    });
  };

  return {
    line,
    busy,
    dismiss: () => setLine(null),
    add: (list, kind) => {
      if (working.current || kind.picks.length === 0) return;
      working.current = true;
      setBusy(true);
      void write(list.id, kind.picks).then(
        ({ added, skipped, edits, error }) => {
          working.current = false;
          setBusy(false);
          const undoAdd =
            edits.length === 0 ? null : () => void undo(list, edits);
          if (error !== null) {
            feedback("refuse");
            // What did go on is said, and can be taken off again.
            setLine({
              title:
                added > 0
                  ? `Added ${formatCount(added)} of ${formatCount(kind.picks.length)} to ${list.name}`
                  : "Couldn’t add them",
              sub: error,
              undo: undoAdd,
              failed: true,
            });
            return;
          }
          const facts = [
            ...(skipped > 0 ? [`${formatCount(skipped)} already there`] : []),
            ...(kind.unrated > 0
              ? [`${formatCount(kind.unrated)} not rated`]
              : []),
          ];
          feedback("success");
          setLine({
            title:
              added === 0
                ? `Already on ${list.name}`
                : `Added ${formatCount(added)} to ${list.name}`,
            sub: added === 0 ? null : facts.join(" · ") || null,
            undo: undoAdd,
            failed: false,
          });
          onAdded(kind);
        },
      );
    },
  };
}
