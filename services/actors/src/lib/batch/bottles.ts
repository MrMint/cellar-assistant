/**
 * `ADD`, `MOVE`, `FINISH` and `PUT_BACK`: pages of bottles, written by
 * `CellarActor`'s `*Many` methods.
 * What each function owes is on `BatchHandler` (`contracts/batches.ts`).
 */
import {
  type BatchHandler,
  type BottlesPayload,
  notBuilt,
} from "@cellar-assistant/contracts";
import type { BatchDeps } from "./index.ts";

type Handler = BatchHandler<BottlesPayload, BatchDeps>;

export const openBottleCall: Handler["open"] = async () =>
  notBuilt("openBottleCall");

export const bottlePageSize: Handler["pageSize"] = () =>
  notBuilt("bottlePageSize");

export const runBottlePage: Handler["runPage"] = async () =>
  notBuilt("runBottlePage");

export const undoBottlePage: Handler["undoPage"] = async () =>
  notBuilt("undoBottlePage");
