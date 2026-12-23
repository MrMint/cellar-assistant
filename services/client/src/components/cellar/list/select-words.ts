import { batchState } from "@/components/batch/batch-words";
import type { BottleBatch } from "@/lib/api/batch";
import { formatCount } from "./model";
import {
  actCount,
  MOST_BOTTLES,
  type SelectAct,
  type SelectAction,
} from "./useSelectActs";

const VERBS: Record<
  SelectAction,
  { doing: string; not: string; couldnt: string }
> = {
  MOVE: { doing: "Moving", not: "not moved", couldnt: "move them" },
  FINISH: { doing: "Finishing", not: "not finished", couldnt: "finish them" },
  PUT_BACK: {
    doing: "Putting back",
    not: "not put back",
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
  /** The list's name: said while nothing is ticked. */
  where: string;
  /** What a stopped or part-failed act was, when only its rest is shown. */
  left: SelectAction | null;
}): HeadWords => {
  if (count === 0) return { title: "Select bottles", sub: where };
  const facts = [
    ...(count > MOST_BOTTLES
      ? [`${formatCount(MOST_BOTTLES)} at most at a time`]
      : []),
    ...(left === null ? [] : [VERBS[left].not]),
    ...(here === count
      ? []
      : [here === 0 ? "none shown here" : `${formatCount(here)} shown here`]),
  ];
  return {
    title: `${formatCount(count)} selected`,
    sub: facts.join(" · ") || null,
    facts: true,
  };
};

/** "Couldn’t move them": the server took none of it. */
export const refusedWords = (act: SelectAct): string =>
  `Couldn’t ${VERBS[act.action].couldnt}`;

/** Stopped with a rest nobody has ticked: "Move the other 16" (LB3). */
export const isStopped = (batch: BottleBatch): boolean =>
  batchState(batch) === "stopped";
