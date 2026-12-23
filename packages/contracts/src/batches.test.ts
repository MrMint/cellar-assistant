import { describe, expect, it } from "vitest";
import { BATCH_STATUSES, batchStatusOf } from "./batches.ts";
import {
  ActorError,
  ConflictError,
  isNotBuilt,
  NotBuiltError,
  notBuilt,
} from "./errors.ts";
import { JOB_STATUSES } from "./jobs.ts";

describe("batchStatusOf", () => {
  it("tells a run from an undo, and a stop from an end", () => {
    const table = JOB_STATUSES.map((status) => [
      status,
      batchStatusOf(status, "RUN"),
      batchStatusOf(status, "UNDO"),
    ]);
    expect(table).toEqual([
      ["pending", "COLLECTING", "COLLECTING"],
      ["running", "RUNNING", "UNDOING"],
      ["completed", "COMPLETED", "UNDONE"],
      ["failed", "FAILED", "FAILED"],
      ["cancelled", "STOPPED", "STOPPED"],
    ]);
    expect(new Set(table.flatMap(([, run, undo]) => [run, undo]))).toEqual(
      new Set(BATCH_STATUSES),
    );
  });
});

describe("notBuilt", () => {
  it("throws one typed refusal, known again after the wire", () => {
    expect(() => notBuilt("X.y")).toThrow(NotBuiltError);
    const wired = new ActorError("CONFLICT", "X.y is not built yet");
    expect(isNotBuilt(wired)).toBe(true);
    expect(isNotBuilt(new ConflictError("already there"))).toBe(false);
    expect(isNotBuilt(new Error("X.y is not built yet"))).toBe(false);
  });
});
