/**
 * One add of 1 to 99 bottles, as the batch it is (Q1): sent, waited for, and
 * taken back. The caller mints `batchId` once per add and sends it again on a
 * retry, so nothing goes in twice.
 *
 * The same id sent again answers with the batch as it stands, whatever is
 * asked the second time. So how many went in is `bottlesDone`, never the
 * number that was sent.
 */
import type { Client } from "urql";
import {
  type TakenBack,
  takenBackWords,
} from "@/components/capture/import/take-back";
import {
  type AddBottlesInput,
  addBottles,
  type BatchResult,
  type BottleBatch,
  BottleBatchQuery,
  resumeBatch,
  setBatchBottleCount,
  toBatch,
  undoBatch,
} from "@/lib/api/batch";
import { failureFromTransport } from "@/lib/api/result";
import { readSoon } from "./read-soon";

const ASK_MS = 700;
/** A page of 99 is answered at once: this is for one that had to wait. */
const ASKS = 20;

const isMoving = ({ status }: BottleBatch): boolean =>
  status === "COLLECTING" || status === "RUNNING" || status === "UNDOING";

/** The batch once it stands still. No answer when it never does. */
const settled = async (
  client: Client,
  result: BatchResult,
): Promise<BatchResult> => {
  let now = result;
  for (let asks = 0; now.ok && isMoving(now.data); asks += 1) {
    if (asks === ASKS) {
      return {
        ok: false,
        error: failureFromTransport({ message: "It is still going." }),
      };
    }
    await new Promise((resolve) => setTimeout(resolve, ASK_MS));
    const { data } = await client
      .query(
        BottleBatchQuery,
        { id: now.data.id },
        { requestPolicy: "network-only" },
      )
      .toPromise();
    if (data?.bottleBatch) now = { ok: true, data: toBatch(data.bottleBatch) };
  }
  return now;
};

/** Bottles of it that are not in yet and could be. */
export const isShort = (batch: BottleBatch): boolean =>
  batch.status === "FAILED" ||
  batch.status === "STOPPED" ||
  batch.bottlesFailed > 0;

/** Adds them, and answers once they are in: at least one bottle is. */
export const addBatch = async (
  client: Client,
  input: AddBottlesInput,
): Promise<BatchResult> => {
  let result = await settled(client, await addBottles(client, input));
  // One that broke off goes on, with the same bottles.
  if (result.ok && isShort(result.data)) {
    const on = await settled(
      client,
      await resumeBatch(client, input.batchId, true),
    );
    if (on.ok) result = on;
  }
  if (!result.ok || result.data.bottlesDone > 0) return result;
  return {
    ok: false,
    error: {
      __typename: "ConflictError",
      code: "UNKNOWN",
      reason: null,
      retryAt: null,
      message: "None of the bottles went in.",
    },
  };
};

/** "Make it 6". The answer's `bottlesDone` is the number there is now. */
export const makeItCount = async (
  client: Client,
  batchId: string,
  quantity: number,
): Promise<BatchResult> =>
  settled(client, await setBatchBottleCount(client, batchId, quantity));

/** Looks after a lost answer: the write may still be on its way. */
const LOOKS = 3;

/**
 * How many a batch has in now, after "Make it 6" lost its answer (R-400): the
 * server is asked until it says `wanted`, or says the same as before a few
 * times over. Null when it can't be asked.
 */
export const countAfterLoss = async (
  client: Client,
  batchId: string,
  wanted: number,
): Promise<number | null> => {
  let count: number | null = null;
  for (let look = 1; look <= LOOKS; look += 1) {
    const { data } = await readSoon(client, BottleBatchQuery, { id: batchId });
    if (data?.bottleBatch) {
      const batch = toBatch(data.bottleBatch);
      count = isMoving(batch) ? null : batch.bottlesDone;
      if (count === wanted) return count;
    }
    if (look < LOOKS) {
      await new Promise((resolve) => setTimeout(resolve, ASK_MS));
    }
  }
  return count;
};

/** Said when a day has gone by (`BATCH_EXPIRED`): the bottles stay. */
export const TOO_LATE = "Too late to undo. It’s been over a day.";

/**
 * Undo, counted as {@link TakenBack} counts: what was poured, logged or moved
 * since stays. Null when nobody heard; again is safe. Throws {@link TOO_LATE}.
 */
export const takeBackBatch = async (
  client: Client,
  batchId: string,
): Promise<TakenBack | null> => {
  const result = await settled(client, await undoBatch(client, batchId));
  if (result.ok) {
    return {
      removed: result.data.bottlesUndone,
      kept: result.data.bottlesStayed,
      missing: 0,
    };
  }
  if (result.error.reason === "BATCH_EXPIRED") throw new Error(TOO_LATE);
  return null;
};

/**
 * C10's Undo: the check-in and the drink it made. Throws in words when they
 * stay, or when nobody heard; again is safe.
 */
export const undoNewCheckIn = async (
  client: Client,
  batchId: string,
): Promise<void> => {
  const result = await settled(client, await undoBatch(client, batchId));
  if (!result.ok) {
    throw new Error(
      result.error.reason === "BATCH_EXPIRED"
        ? TOO_LATE
        : "Couldn’t undo that. You’re still checked in. Try again.",
    );
  }
  // It names its check-in for as long as there is one.
  if (result.data.checkInId !== null) {
    throw new Error("It was changed since, so your check-in stays.");
  }
};

/**
 * What came back out, in words. A batch keeps what was moved as well as what
 * was opened or logged, so it says so.
 */
export const undoneWords = (out: TakenBack): string =>
  out.kept === 0
    ? takenBackWords(out)
    : `${out.removed === 0 ? "Nothing was taken back." : `Took back ${out.removed}.`} ${
        out.kept === 1
          ? "1 was opened, logged or moved, so it stayed."
          : `${out.kept} were opened, logged or moved, so they stayed.`
      }`;

/** Why "Make it 4" didn't happen, in words (L9). */
export const makeItProblem = (reason: string | null): string => {
  switch (reason) {
    case "BATCH_TOUCHED":
      return "Some were poured or moved. Can’t take out that many.";
    case "BATCH_EXPIRED":
      return "Too late to change it. It’s been over a day.";
    case "BATCH_RUNNING":
      return "Still adding. Try again in a moment.";
    default:
      return "Couldn’t save. Try again.";
  }
};
