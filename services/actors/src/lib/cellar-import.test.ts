/**
 * F-62 (FR-10): what a replayed import page answers. The database half (a
 * real replay after a part-way failure) is in `cellar-actor-import.test.ts`;
 * this pins `heldImportResult`'s arithmetic over a stub that answers which
 * bottle ids are held.
 */
import { describe, expect, it } from "vitest";
import {
  heldImportResult,
  type ImportPlan,
  importCellarItemId,
} from "./cellar-import.ts";
import type { DbOrTx } from "./db.ts";

const CELLAR = "11111111-1111-4111-8111-111111111111";
const IMPORT = "22222222-2222-4222-8222-222222222222";
const WINE = "33333333-3333-4333-8333-333333333333";
const BEER = "44444444-4444-4444-8444-444444444444";

const id = (row: number, n: number) =>
  importCellarItemId(CELLAR, IMPORT, row, n);

/** A `tx` whose one select answers `held`, whatever it is asked. */
const holding = (held: readonly string[]): DbOrTx =>
  ({
    select: () => ({
      from: () => ({
        where: async () => held.map((value) => ({ id: value })),
      }),
    }),
  }) as unknown as DbOrTx;

/** Row 0: wine x2; row 1: beer x1 (picked after a failure); row 2: a draft. */
const plan: ImportPlan = {
  bottles: [
    { id: id(0, 0), rowIndex: 0, item: { type: "WINE", id: WINE } },
    { id: id(0, 1), rowIndex: 0, item: { type: "WINE", id: WINE } },
    { id: id(1, 0), rowIndex: 1, item: { type: "BEER", id: BEER } },
  ],
  result: {
    added: 3,
    toFinish: 1,
    rows: [
      { rowIndex: 0, cellarItemId: id(0, 0), draftId: null },
      { rowIndex: 1, cellarItemId: id(1, 0), draftId: null },
      { rowIndex: 2, cellarItemId: null, draftId: "d-2" },
    ],
  },
};

describe("heldImportResult (F-62)", () => {
  it("counts only held bottles, and names a bottle only for a row that holds one", async () => {
    // The first try wrote row 0 as x1; row 1 was a draft that failed to open.
    const result = await heldImportResult(holding([id(0, 0)]), plan);
    expect(result).toEqual({
      added: 1,
      toFinish: 1,
      rows: [
        { rowIndex: 0, cellarItemId: id(0, 0), draftId: null },
        { rowIndex: 1, cellarItemId: null, draftId: null },
        { rowIndex: 2, cellarItemId: null, draftId: "d-2" },
      ],
    });
  });

  it("names a row's first held bottle when an earlier one was removed", async () => {
    const result = await heldImportResult(
      holding([id(0, 1).toUpperCase(), id(1, 0)]),
      plan,
    );
    expect(result.added).toBe(2);
    expect(result.rows.map((row) => row.cellarItemId)).toEqual([
      id(0, 1),
      id(1, 0),
      null,
    ]);
  });

  it("answers the plan unchanged when every bottle is held", async () => {
    const all = plan.bottles.map((bottle) => bottle.id);
    expect(await heldImportResult(holding(all), plan)).toEqual(plan.result);
  });
});
