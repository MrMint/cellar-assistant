"use client";

import { useCallback, useEffect, useRef } from "react";
import { useClient } from "urql";
import { countAfterLoss, makeItCount, makeItProblem } from "./add-batch";

/** Between two looks at a number that couldn't be read. */
const LOOK_AGAIN_MS = 3000;

/**
 * "Make it 6" on a batch: what is wrong, in words, or null once it is so.
 *
 * `onCount` hears how many are in, always from the server, and null when the
 * write's answer was lost and nobody can say (R-400). Then it is asked until
 * it is known, for as long as the caller is on the page.
 */
export function useMakeIt(): (
  batchId: string,
  count: number,
  onCount: (count: number | null) => void,
) => Promise<string | null> {
  const client = useClient();
  /** The newest write of each batch: an older one's looks are over. */
  const turns = useRef(new Map<string, symbol>());
  useEffect(() => {
    const mine = turns.current;
    return () => mine.clear();
  }, []);
  return useCallback(
    async (batchId, count, onCount) => {
      const turn = Symbol(batchId);
      turns.current.set(batchId, turn);
      const isNewest = () => turns.current.get(batchId) === turn;
      const made = await makeItCount(client, batchId, count);
      if (made.ok) {
        onCount(made.data.bottlesDone);
        return null;
      }
      if (made.error.code !== "TRANSPORT") {
        return makeItProblem(made.error.reason);
      }
      const now = await countAfterLoss(client, batchId, count);
      onCount(now);
      if (now === count) return null;
      if (now === null) {
        const again = () =>
          window.setTimeout(() => void lookAgain(), LOOK_AGAIN_MS);
        const lookAgain = async () => {
          if (!isNewest()) return;
          const found = await countAfterLoss(client, batchId, count);
          if (!isNewest()) return;
          if (found === null) again();
          else onCount(found);
        };
        again();
      }
      return makeItProblem(null);
    },
    [client],
  );
}
