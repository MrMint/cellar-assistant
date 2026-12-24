/** A batch for tests: Finish-many's 402 bottles, as they went in. */
import type { BatchView } from "./batch-words";

export const HOME = { id: "home", name: "Home Cellar" };
export const LAKE = { id: "lake", name: "Lake House Fridge" };

// Local time, so the words read the same in every zone.
export const STARTED = new Date(2026, 11, 22, 15, 12).toISOString();
export const NOW = new Date(2026, 11, 22, 15, 20);

export const batchOf = (over: Partial<BatchView> = {}): BatchView => ({
  id: "batch-1",
  action: "CONFIRM_DRAFTS",
  status: "COMPLETED",
  createdAt: STARTED,
  undoableUntil: new Date(2026, 11, 23, 15, 12).toISOString(),
  bottlesTotal: 402,
  bottlesDone: 402,
  bottlesFailed: 0,
  bottlesSkipped: 0,
  bottlesUndone: 0,
  bottlesStayed: 0,
  locationsCleared: 0,
  cellars: [
    { cellar: HOME, bottles: 371 },
    { cellar: LAKE, bottles: 31 },
  ],
  ...over,
});
