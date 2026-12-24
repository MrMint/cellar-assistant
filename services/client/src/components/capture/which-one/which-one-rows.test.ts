import { describe, expect, test } from "bun:test";
import { candidateRows } from "./which-one-rows";

const node = (
  id: string,
  confidence: number,
  opts: {
    vintage?: string | null;
    maker?: string;
    cellars?: string[];
    sealed?: number;
    open?: number;
  } = {},
) => ({
  node: {
    confidence,
    item: {
      __typename: "Wine",
      id,
      type: "WINE",
      name: `Name ${id}`,
      vintage: opts.vintage ?? null,
      brands: {
        edges:
          opts.maker === undefined
            ? []
            : [{ node: { brand: { name: opts.maker } } }],
      },
      myBottleCounts: {
        edges: (opts.cellars ?? []).map((cellarId) => ({
          node: {
            cellarId,
            sealed: opts.sealed ?? 1,
            open: opts.open ?? 0,
          },
        })),
      },
    },
  },
});

describe("candidateRows (MC-whichone-sheet)", () => {
  test("keeps the server's order, whatever the confidences", () => {
    const rows = candidateRows(
      { candidates: { edges: [node("b", 0.4), node("a", 0.9)] } },
      null,
    );
    expect(rows.map((row) => row.item.id)).toEqual(["b", "a"]);
  });

  test("meta is year · maker, and empty when neither is known", () => {
    const rows = candidateRows(
      {
        candidates: {
          edges: [
            node("a", 1, { vintage: "2006-01-01", maker: "Maker" }),
            node("b", 1),
          ],
        },
      },
      null,
    );
    expect(rows.map((row) => row.meta)).toEqual(["2006 · Maker", ""]);
  });

  test("R-399: says how many there are, not how many were read", () => {
    const edges = [node("a", 1, { cellars: ["c1"], sealed: 54, open: 2 })];
    const [row] = candidateRows({ candidates: { edges } }, "c1");
    expect(row?.bottlesHere).toBe(56);
    expect(row?.inCellar).toBe(true);
  });

  test("inCellar only for a bottle in the target cellar", () => {
    const edges = [
      node("a", 1, { cellars: ["c1"] }),
      node("b", 1, { cellars: ["c2"] }),
    ];
    expect(
      candidateRows({ candidates: { edges } }, "c1").map((row) => row.inCellar),
    ).toEqual([true, false]);
    expect(
      candidateRows({ candidates: { edges } }, null).map((row) => row.inCellar),
    ).toEqual([false, false]);
  });
});
