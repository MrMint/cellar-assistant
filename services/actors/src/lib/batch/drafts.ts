/**
 * `CONFIRM_DRAFTS`, `IMPORT`, `SET_DRAFTS` and `CHECK_IN_NEW`: pages of drafts
 * and rows, through `ItemOnboardingActor`, `ItemActor`, `CellarActor` and
 * `CheckInActor`.
 * What each function owes is on `BatchHandler` (`contracts/batches.ts`).
 */
import {
  type BatchHandler,
  type DraftsPayload,
  notBuilt,
} from "@cellar-assistant/contracts";
import type { BatchDeps } from "./index.ts";

type Handler = BatchHandler<DraftsPayload, BatchDeps>;

export const openDraftCall: Handler["open"] = async () =>
  notBuilt("openDraftCall");

export const draftPageSize: Handler["pageSize"] = () =>
  notBuilt("draftPageSize");

export const runDraftPage: Handler["runPage"] = async () =>
  notBuilt("runDraftPage");

export const undoDraftPage: Handler["undoPage"] = async () =>
  notBuilt("undoDraftPage");
