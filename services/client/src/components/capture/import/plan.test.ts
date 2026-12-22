/**
 * J-44's write path, client half. The server refuses a stranger and a
 * cellar the caller cannot add to (importbe's tests); here, what the client
 * would send: only into the picked cellar, never a guessed item for an
 * unsure row, nothing when there is nothing to write, and every page of
 * one import under the same id so a retry writes nothing twice.
 */
import { describe, expect, it } from "bun:test";
import type { ImportRow } from "./columns";
import * as plan from "./plan";
import {
  chunk,
  type ImportSend,
  outcomeOf,
  planOf,
  type RowMatch,
  runImport,
  type SentIn,
} from "./plan";

const row = (rowIndex: number, over: Partial<ImportRow> = {}): ImportRow => ({
  rowIndex,
  name: `Row ${rowIndex}`,
  maker: "",
  itemType: null,
  vintage: null,
  quantity: 1,
  ...over,
});

const cand = (itemId: string, itemType: "WINE" | "BEER" = "WINE") => ({
  itemId,
  name: itemId,
  itemType,
  vintage: null,
  score: 0.9,
});

const match = (
  rowIndex: number,
  status: RowMatch["status"],
  ids: string[] = [],
): RowMatch => ({ rowIndex, status, candidates: ids.map((id) => cand(id)) });

describe("outcomeOf", () => {
  it("adds a MATCH as its first candidate", () => {
    expect(outcomeOf(row(0), match(0, "MATCH", ["a", "b"]))).toEqual({
      kind: "add",
      itemId: "a",
      itemType: "WINE",
    });
  });

  it("never adds an item for CHECK: it is a draft, however close the first candidate", () => {
    const outcome = outcomeOf(row(0), match(0, "CHECK", ["a", "b"]));
    expect(outcome.kind).toBe("draft");
    expect("itemId" in outcome).toBe(false);
  });

  it("files NEW as a draft under the row's own kind", () => {
    expect(outcomeOf(row(0, { itemType: "TEA" }), match(0, "NEW"))).toEqual({
      kind: "draft",
      itemType: "TEA",
    });
  });

  it("holds a NEW row with no kind rather than guess one", () => {
    expect(outcomeOf(row(0), match(0, "NEW"))).toEqual({
      kind: "hold",
      why: "kind",
    });
  });

  it("holds a row the catalogue has not answered", () => {
    expect(outcomeOf(row(0, { itemType: "WINE" }), undefined).kind).toBe(
      "hold",
    );
  });

  it("'Add as new' overrides a MATCH: a draft, no item", () => {
    const outcome = outcomeOf(
      row(0, { itemType: "BEER" }),
      match(0, "MATCH", ["a"]),
      { kind: "new" },
    );
    expect(outcome).toEqual({ kind: "draft", itemType: "BEER" });
  });

  it("'Add as new' with no kind is held, not filed under a guessed kind", () => {
    expect(outcomeOf(row(0), match(0, "NEW"), { kind: "new" })).toEqual({
      kind: "hold",
      why: "kind",
    });
  });

  it("a picked match adds that item", () => {
    expect(
      outcomeOf(row(0), match(0, "CHECK", ["a", "b"]), {
        kind: "item",
        itemId: "b",
        itemType: "BEER",
      }),
    ).toEqual({ kind: "add", itemId: "b", itemType: "BEER" });
  });
});

describe("planOf", () => {
  it("counts adds, drafts and held rows and writes only the first two", () => {
    const rows = [row(0), row(1, { itemType: "WINE" }), row(2), row(3)];
    const matches = new Map([
      [0, match(0, "MATCH", ["a"])],
      [1, match(1, "NEW")],
      [2, match(2, "NEW")],
    ]);
    const plan = planOf(rows, matches);
    expect(plan).toMatchObject({ adds: 1, drafts: 1, held: 2 });
    expect(plan.rows.map((r) => r.rowIndex)).toEqual([0, 1]);
    expect(plan.rows[1]?.itemId).toBeUndefined();
  });

  it("VF-1: says how many rows are held for want of a kind", () => {
    const rows = [row(0), row(1), row(2, { itemType: "BEER" })];
    const matches = new Map([
      [0, match(0, "NEW")],
      [2, match(2, "NEW")],
    ]);
    expect(planOf(rows, matches)).toMatchObject({ held: 2, noKind: 1 });
  });

  it("R-121: a CHECK nobody answered asks, under the row's own kind or none", () => {
    const matches = new Map([
      [0, match(0, "CHECK", ["a", "b"])],
      [1, match(1, "CHECK", ["a"])],
    ]);
    const rows = [row(0), row(1, { itemType: "BEER" })];
    for (const written of [
      planOf(rows, matches).rows,
      plan.draftsOf(rows, matches),
    ]) {
      expect(written.map((r) => [r.itemType, r.askWhichOne])).toEqual([
        [null, true],
        ["BEER", true],
      ]);
      expect(written.every((r) => r.itemId === undefined)).toBe(true);
    }
    const picked = new Map([[1, { kind: "new" } as const]]);
    expect(planOf(rows, matches, picked).rows[1]?.askWhichOne).toBeUndefined();
  });

  it("VF-2: a draft takes the file's maker, a bottle doesn't need it", () => {
    const rows = [
      row(0, { itemType: "WINE", maker: "Quillmarsh Estate" }),
      row(1, { maker: "Elsewhere" }),
      row(2, { itemType: "WINE", maker: "m".repeat(600) }),
    ];
    const matches = new Map([
      [0, match(0, "NEW")],
      [1, match(1, "MATCH", ["a"])],
      [2, match(2, "NEW")],
    ]);
    const written = planOf(rows, matches).rows;
    expect(written[0]?.maker).toBe("Quillmarsh Estate");
    expect(written[1]?.maker).toBeUndefined();
    expect(written[2]?.maker).toHaveLength(500);
  });
});

describe("the import's cellar rule", () => {
  // F-32: one rule for Add and import. The route takes the Add dialog's
  // `defaultAddCellar` (covered in AddDialog.test.tsx), so plan keeps no copy.
  it("is not a second copy here", () => {
    expect("targetCellarOf" in plan).toBe(false);
  });
});

describe("runImport", () => {
  const ok = (n: number): ReturnType<ImportSend> =>
    Promise.resolve({
      ok: true,
      added: n,
      toFinish: 0,
      firstIds: [],
      cellarItemIds: [],
      draftIds: [],
    });

  it("sends nothing when there is nothing to write", async () => {
    let calls = 0;
    const send: ImportSend = () => {
      calls += 1;
      return ok(0);
    };
    await runImport({ cellarId: "c1", importId: "i1", rows: [], send });
    expect(calls).toBe(0);
  });

  it("writes every page into the picked cellar under one import id", async () => {
    const seen: { cellarId: string; importId: string; n: number }[] = [];
    const send: ImportSend = ({ input }) => {
      seen.push({
        cellarId: input.cellarId,
        importId: input.importId,
        n: input.rows.length,
      });
      return ok(input.rows.length);
    };
    const rows = Array.from({ length: 230 }, (_, i) => ({
      rowIndex: i,
      itemId: `x${i}`,
      itemType: "WINE" as const,
      name: `n${i}`,
      vintage: null,
      quantity: 1,
    }));
    const outcome = await runImport({
      cellarId: "mine",
      importId: "imp",
      rows,
      send,
    });
    expect(seen).toEqual([
      { cellarId: "mine", importId: "imp", n: 100 },
      { cellarId: "mine", importId: "imp", n: 100 },
      { cellarId: "mine", importId: "imp", n: 30 },
    ]);
    expect(outcome).toMatchObject({ ok: true, added: 230 });
  });

  it("stops at the first refusal and writes no later page", async () => {
    let calls = 0;
    const send: ImportSend = () => {
      calls += 1;
      return Promise.resolve({ ok: false, message: "No" });
    };
    const rows = Array.from({ length: 150 }, (_, i) => ({
      rowIndex: i,
      itemType: "WINE" as const,
      name: `n${i}`,
      vintage: null,
      quantity: 1,
    }));
    const outcome = await runImport({
      cellarId: "c",
      importId: "i",
      rows,
      send,
    });
    expect(calls).toBe(1);
    expect(outcome.ok).toBe(false);
  });

  it("F-75: counts every page's drafts, not the last page's", async () => {
    const send: ImportSend = ({ input }) =>
      Promise.resolve({
        ok: true,
        added: 0,
        toFinish: input.rows.length,
        firstIds: [],
        cellarItemIds: [],
        draftIds: [],
      });
    const rows = Array.from({ length: 150 }, (_, i) => ({
      rowIndex: i,
      itemType: "WINE" as const,
      name: `n${i}`,
      vintage: null,
      quantity: 1,
    }));
    const outcome = await runImport({
      cellarId: "c",
      importId: "i",
      rows,
      send,
    });
    expect(outcome).toMatchObject({ ok: true, toFinish: 150 });
  });

  it("chunks at 100", () => {
    expect(chunk([1, 2, 3], 2)).toEqual([[1, 2], [3]]);
  });
});

describe("the per-call bottle cap (F-39)", () => {
  const rowsOf = (n: number, quantity: number) =>
    Array.from({ length: n }, (_, i) => ({
      rowIndex: i,
      itemType: "WINE" as const,
      name: `n${i}`,
      vintage: null,
      quantity,
    }));

  it("never sends a call over IMPORT_BOTTLES_MAX bottles", async () => {
    const pages: number[] = [];
    const send: ImportSend = ({ input }) => {
      pages.push(input.rows.reduce((sum, row) => sum + row.quantity, 0));
      return Promise.resolve({
        ok: true,
        added: pages.at(-1) ?? 0,
        toFinish: 0,
        firstIds: [],
        cellarItemIds: [],
        draftIds: [],
      });
    };
    // 100 rows of 24 is 2,400 bottles: one page by rows, three by bottles.
    const outcome = await runImport({
      cellarId: "c",
      importId: "i",
      rows: rowsOf(100, 24),
      send,
    });
    expect(Math.max(...pages)).toBeLessThanOrEqual(plan.IMPORT_BOTTLES_MAX);
    expect(pages.reduce((a, b) => a + b, 0)).toBe(2_400);
    expect(outcome).toMatchObject({ ok: true, added: 2_400 });
  });

  it("mirrors the actor's cap", async () => {
    const contracts = await import("@cellar-assistant/contracts");
    expect(plan.IMPORT_BOTTLES_MAX).toBe(contracts.IMPORT_BOTTLES_MAX);
  });

  it("warns before sending a sheet over the cap, and not at it", () => {
    expect(plan.capWarning(rowsOf(40, 25))).toBeNull();
    expect(plan.capWarning(rowsOf(41, 25))).toBe(
      "1,025 bottles is more than 1,000 in one go, so they go in as 2 sends",
    );
  });
});

describe("R-159: a retry after a send that failed part-way", () => {
  /** The actor's page rule: a page it holds any of is not written again. */
  const cellar = () => {
    const times = new Map<number, number>();
    let calls = 0;
    let failOn: number | null = null;
    const send: ImportSend = async ({ input }) => {
      calls += 1;
      if (calls === failOn) return { ok: false, message: "no" };
      const replay = input.rows.some((each) => times.has(each.rowIndex));
      if (!replay)
        for (const { rowIndex } of input.rows)
          times.set(rowIndex, (times.get(rowIndex) ?? 0) + 1);
      const held = input.rows.filter((each) => times.has(each.rowIndex));
      return {
        ok: true,
        added: held.length,
        toFinish: 0,
        firstIds: held.map((each) => String(each.rowIndex)),
        cellarItemIds: [],
        draftIds: [],
      };
    };
    return {
      times,
      send,
      failNext: (page: number) => {
        failOn = calls + page;
      },
    };
  };
  const rowsBut = (...left: number[]) =>
    Array.from({ length: 250 }, (_, rowIndex) => rowIndex)
      .filter((rowIndex) => !left.includes(rowIndex))
      .map((rowIndex) => ({
        rowIndex,
        itemId: `i${rowIndex}`,
        itemType: "WINE" as const,
        name: `Row ${rowIndex}`,
        vintage: null,
        quantity: 1,
      }));

  for (const [what, first, second] of [
    ["a row joins", rowsBut(5), rowsBut()],
    ["a row leaves", rowsBut(), rowsBut(5)],
    ["one joins and one leaves", rowsBut(5), rowsBut(150)],
  ] as const) {
    it(`${what}: every row is added once, and none is missing`, async () => {
      const { times, send, failNext } = cellar();
      let sentIn: SentIn = new Map();
      const run = (rows: typeof first) =>
        runImport({
          cellarId: "c",
          importId: "same",
          rows,
          send,
          sentIn,
          onSend: (next) => {
            sentIn = next;
          },
        });
      failNext(2);
      expect((await run(first)).ok).toBe(false);
      expect(times.size).toBe(100);
      // The retry fails part-way too, with the rows changed.
      failNext(3);
      expect((await run(second)).ok).toBe(false);
      const last = await run(second);
      expect(last).toMatchObject({ ok: true, added: second.length });
      for (const { rowIndex } of second) expect(times.get(rowIndex)).toBe(1);
    });
  }
});
