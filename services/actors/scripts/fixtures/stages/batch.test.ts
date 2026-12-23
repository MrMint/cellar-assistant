/** The batch stage's splits make the board's numbers from the corpus. */
import { describe, expect, it } from "vitest";
import { IMPORT_COUNTS, MANY_COUNTS } from "../corpus/many.ts";
import { FIXTURES } from "../registry.ts";
import {
  BATCH_IN,
  POURED,
  readyDrafts,
  readyRows,
  splitAt,
  stateOf,
} from "./batch.ts";

const bottles = (xs: readonly { readonly quantity: number }[]) =>
  xs.reduce((sum, x) => sum + x.quantity, 0);

describe("batch", () => {
  it("takes the drafts and rows the pages do", () => {
    expect(readyDrafts()).toHaveLength(MANY_COUNTS.ready);
    expect(bottles(readyDrafts())).toBe(MANY_COUNTS.bottles);
    expect(readyRows()).toHaveLength(IMPORT_COUNTS.ready);
    expect(bottles(readyRows())).toBe(IMPORT_COUNTS.readyBottles);
    // A new wine or spirit sent with no style goes to To finish, not in.
    for (const row of readyRows())
      if (row.itemType === "WINE" || row.itemType === "SPIRIT")
        expect(row, row.name).toHaveProperty("style");
  });

  it.each(["running", "stopped", "part-failed"] as const)(
    "%s: the board's bottles are in, and every draft is in one part",
    (state) => {
      const { inside, rest } = splitAt(readyDrafts(), BATCH_IN[state]);
      expect(bottles(inside)).toBe(BATCH_IN[state]);
      expect(inside.length + rest.length).toBe(MANY_COUNTS.ready);
      expect(bottles(rest)).toBeGreaterThan(0);
    },
  );

  it("splits the import, and refuses more bottles than there are", () => {
    const { inside } = splitAt(readyRows(), BATCH_IN.import);
    expect(bottles(inside)).toBe(BATCH_IN.import);
    expect(() => splitAt(readyRows(), 9999)).toThrow(/short/);
  });

  it("has a single bottle for each one poured since", () => {
    expect(
      readyDrafts().filter((d) => d.quantity === 1).length,
    ).toBeGreaterThanOrEqual(POURED);
  });

  it("reads the state from the arguments, and each fixture asks for one", () => {
    expect(stateOf(["--import", "--part-failed"])).toBe("part-failed");
    expect(stateOf(["--poured"])).toBe("done");
    const states = FIXTURES.flatMap((f) =>
      f.runs
        .filter((r) => r.stage === "batch")
        .map((r) => stateOf(r.args ?? [])),
    );
    expect(states).toEqual([
      "running",
      "stopped",
      "part-failed",
      "done",
      "part-failed",
    ]);
  });
});
