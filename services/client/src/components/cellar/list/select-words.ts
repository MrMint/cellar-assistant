import { batchState } from "@/components/batch/batch-words";
import type { BottleBatch } from "@/lib/api/batch";
import { formatCount } from "./model";
import {
  type Again,
  actCount,
  MOST_BOTTLES,
  type SelectAct,
  type SelectAction,
  type Untaken,
} from "./useSelectActs";

const VERBS: Record<
  SelectAction,
  { go: string; doing: string; done: string; couldnt: string }
> = {
  MOVE: { go: "Move", doing: "Moving", done: "moved", couldnt: "move them" },
  FINISH: {
    go: "Finish",
    doing: "Finishing",
    done: "finished",
    couldnt: "finish them",
  },
  PUT_BACK: {
    go: "Put back",
    doing: "Putting back",
    done: "put back",
    couldnt: "put them back",
  },
};

export type HeadWords = {
  title: string;
  sub: string | null;
  /** `sub` says what the number hides, not only where this is. */
  facts?: boolean;
};

/** "Moving 57 to Lake House Fridge", and how many were there already. */
export const movingWords = (
  act: SelectAct,
  own: BottleBatch | null,
): HeadWords => {
  const count = actCount(act);
  const there = act.picks.length - count;
  const to =
    act.to === null
      ? ""
      : ` to ${act.to.name ?? own?.cellars[0]?.cellar?.name ?? "your new cellar"}`;
  return {
    title: `${VERBS[act.action].doing} ${formatCount(count)}${to}`,
    facts: true,
    sub: there > 0 ? `${formatCount(there)} already there` : null,
  };
};

/**
 * How many are ticked, and what the number on its own would hide: the ones
 * that aren't on show, and the ones an act left where they were.
 */
export const selectedWords = ({
  count,
  here,
  where,
  left,
}: {
  count: number;
  /** How many of them are on show. */
  here: number;
  /** The list's name: said while the number hides nothing (R-497). */
  where: string;
  /** What a stopped or part-failed act was, when only its rest is shown. */
  left: SelectAction | null;
}): HeadWords => {
  if (count === 0) return { title: "Select bottles", sub: where };
  const facts = [
    ...(count > MOST_BOTTLES
      ? [`${formatCount(MOST_BOTTLES)} at most at a time`]
      : []),
    ...(left === null ? [] : [`not ${VERBS[left].done}`]),
    ...(here === count
      ? []
      : [here === 0 ? "none shown here" : `${formatCount(here)} shown here`]),
  ];
  return {
    title: `${formatCount(count)} selected`,
    sub: facts.join(" · ") || where,
    facts: facts.length > 0,
  };
};

/** "Couldn’t move them": the server took none of it. */
export const refusedWords = (act: SelectAct): string =>
  `Couldn’t ${VERBS[act.action].couldnt}`;

/** Under "Couldn’t reach the server", while that is being asked. */
export const checkingWords = (act: SelectAct): string =>
  `Checking if they were ${VERBS[act.action].done}`;

/** "Try again" for the same bottles; for others what it does: "Finish 1". */
export const againWords = (act: SelectAct, again: Again): string =>
  again.same
    ? "Try again"
    : `${VERBS[act.action].go} ${formatCount(again.picks.length)}`;

/** A press that was not taken, and why: "1 not finished: …" (R-381). */
export const untakenWords = ({ action, count, to }: Untaken): string => {
  const where =
    to === null ? "" : ` to ${to.name === null ? "your new cellar" : to.name}`;
  return `${formatCount(count)} not ${VERBS[action].done}${where}: the answer for the ones before hadn’t come`;
};

/** Some of an act's bottles were deleted, or left your cellars, meanwhile. */
export const goneWords = (gone: number): string =>
  `${formatCount(gone)} ${gone === 1 ? "is" : "are"} no longer there`;

/** Stopped with a rest nobody has ticked: "Move the other 16" (LB3). */
export const isStopped = (batch: BottleBatch): boolean =>
  batchState(batch) === "stopped";
