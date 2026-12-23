import { describe, expect, it } from "vitest";
import {
  BATCH_STATUSES,
  batchStatusOf,
  type MakerMatch,
  makerMatch,
} from "./batches.ts";
import {
  ActorError,
  ConflictError,
  isNotBuilt,
  NotBuiltError,
  notBuilt,
} from "./errors.ts";
import { JOB_STATUSES } from "./jobs.ts";
import {
  draftBatchIds,
  draftBottleId,
  ONBOARDING_QUANTITY_MAX,
} from "./onboarding.ts";

describe("makerMatch (LB22)", () => {
  const CASES: readonly (readonly [
    string | null | undefined,
    string | null | undefined,
    MakerMatch,
  ])[] = [
    // One maker, written two ways.
    ["Same Maker", "same  maker ", "SAME"],
    ["Bodega Norton", "Bodegas Norton", "SAME"],
    ["Bodega Norton", "Norton", "SAME"],
    ["Domaine Tempier", "Dom. Tempier", "SAME"],
    ["Château d’Yquem", "Chateau d'Yquem", "SAME"],
    ["Ch. Margaux", "CHÂTEAU MARGAUX", "SAME"],
    ["Smith & Hook", "Smith and Hook", "SAME"],
    ["Smith&Hook Winery", "Smith and Hook", "SAME"],
    ["J.J. Prüm", "JJ Prum", "SAME"],
    ["Jean-Luc Colombo", "Jean Luc Colombo", "SAME"],
    ["Sierra Nevada Brewing Co.", "Sierra Nevada Brewery", "SAME"],
    ["Ardbeg Distillery", "Ardbeg", "SAME"],
    ["Mikkeller", "MIKKELLER", "SAME"],
    ["Ægir Brewery", "Aegir", "SAME"],
    ["獺祭", "獺祭", "SAME"],
    // Neither names one.
    [null, null, "SAME"],
    ["", undefined, "SAME"],
    ["  ", null, "SAME"],
    // One side says nothing of whose it is.
    ["Some Maker", null, "UNKNOWN"],
    ["", "Has Maker", "UNKNOWN"],
    ["Winery", "Norton", "UNKNOWN"],
    ["Bodega", "Bodegas", "UNKNOWN"],
    ["Domaine", "Domaine", "UNKNOWN"],
    ["The Winery", "The Brewery", "UNKNOWN"],
    ["Winery & Vineyards", null, "UNKNOWN"],
    ["?", "Norton", "UNKNOWN"],
    // Two makers.
    ["Château Margaux", "Château Palmer", "OTHER"],
    ["Bodega Norton", "Bodega Catena", "OTHER"],
    ["Bodega Norton", "Bodega Norton Hijos", "OTHER"],
    ["Stag's Leap Wine Cellars", "Stags' Leap Winery", "OTHER"],
    ["Smith", "Smith & Hook", "OTHER"],
    ["獺祭", "久保田", "OTHER"],
  ];

  it.each(CASES)("%s, %s: %s", (ours, theirs, match) => {
    expect(makerMatch(ours, theirs)).toBe(match);
    expect(makerMatch(theirs, ours)).toBe(match);
  });
});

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

describe("draftBatchIds (WM-1)", () => {
  it("are 21 ids no bottle of the draft has, and move on after an Undo", () => {
    const draft = "6f1c4a52-3b0e-4b83-8a57-3f8d0f6c2d01";
    const ids = [0, 1].flatMap((reopened) => draftBatchIds(draft, reopened));
    const bottles = [0, 1].flatMap((reopened) =>
      Array.from({ length: ONBOARDING_QUANTITY_MAX }, (_, n) =>
        draftBottleId(draft, reopened, n),
      ),
    );
    expect(new Set([...ids, ...bottles]).size).toBe(42 + bottles.length);
    // The order a client tries them in, which it and the server must share.
    expect(draftBatchIds(draft, 0)[0]).toBe(draftBottleId(draft, 0, 127));
    expect(draftBatchIds(draft, 0)[20]).toBe(draftBottleId(draft, 0, 107));
  });
});
