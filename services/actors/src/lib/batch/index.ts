/**
 * Which handler runs a batch action (qa2 PR 2; `contracts/batches.ts` has the
 * rules both follow). `BottleBatchJobActor` calls these four and neither
 * module by itself.
 *
 * Plain calls by name rather than a table of objects, so
 * `model-backed-fields.test.ts` can follow a page to the models it reaches.
 */
import type {
  BatchAction,
  BatchCall,
  BatchEntryResult,
  BatchRun,
  BottlesPayload,
  DraftsPayload,
  NewBatchEntry,
  StoredBatchEntry,
} from "@cellar-assistant/contracts";
import type { DbOrTx } from "../db.ts";
import type { internal } from "../internal-client.ts";
import {
  bottlePageSize,
  openBottleCall,
  runBottlePage,
  undoBottlePage,
} from "./bottles.ts";
import {
  draftPageSize,
  openDraftCall,
  runDraftPage,
  undoDraftPage,
} from "./drafts.ts";

/** "Make it 6" is the job's own act; the bottles are this module's (B16). */
export {
  ADD_BEGUN,
  addBottles,
  bottlesNow,
  newBottleEntries,
  removeBottles,
  requireBottleCount,
} from "./bottles.ts";
export { withLabel } from "./label.ts";

/** What a handler works with. */
export type BatchDeps = {
  /** Reads only: every write is an owning actor's. */
  readonly db: DbOrTx;
  /** `internal`, or a test's stand-in that calls actors in process. */
  readonly actors: typeof internal;
};

const HANDLER = {
  ADD: "bottles",
  MOVE: "bottles",
  FINISH: "bottles",
  PUT_BACK: "bottles",
  CONFIRM_DRAFTS: "drafts",
  IMPORT: "drafts",
  SET_DRAFTS: "drafts",
  CHECK_IN_NEW: "drafts",
} satisfies Record<BatchAction, "bottles" | "drafts">;

const isDraftRun = (run: BatchRun): run is BatchRun<DraftsPayload> =>
  HANDLER[run.payload.action] === "drafts";
const isBottleRun = (run: BatchRun): run is BatchRun<BottlesPayload> =>
  HANDLER[run.payload.action] === "bottles";

const unknownAction = (run: BatchRun): never => {
  throw new Error(`batch ${run.batchId} has an unknown action`);
};

export const openCall = async (
  deps: BatchDeps,
  run: BatchRun,
  call: BatchCall,
): Promise<readonly NewBatchEntry[]> => {
  if (isDraftRun(run)) return openDraftCall(deps, run, call);
  if (isBottleRun(run)) return openBottleCall(deps, run, call);
  return unknownAction(run);
};

export const pageSize = (
  run: BatchRun,
  entries: readonly StoredBatchEntry[],
): number =>
  isDraftRun(run) ? draftPageSize(entries) : bottlePageSize(entries);

export const runPage = async (
  deps: BatchDeps,
  run: BatchRun,
  entries: readonly StoredBatchEntry[],
): Promise<readonly BatchEntryResult[]> => {
  if (isDraftRun(run)) return runDraftPage(deps, run, entries);
  if (isBottleRun(run)) return runBottlePage(deps, run, entries);
  return unknownAction(run);
};

export const undoPage = async (
  deps: BatchDeps,
  run: BatchRun,
  entries: readonly StoredBatchEntry[],
): Promise<readonly BatchEntryResult[]> => {
  if (isDraftRun(run)) return undoDraftPage(deps, run, entries);
  if (isBottleRun(run)) return undoBottlePage(deps, run, entries);
  return unknownAction(run);
};
