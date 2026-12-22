/**
 * F-62 (FR-10): what a replayed import page answers. The database half (a
 * real replay after a part-way failure) is in `cellar-actor-import.test.ts`;
 * this pins `heldImportResult`'s per-row verdicts over a stub that answers
 * which bottles are held and which item each holds.
 */
import type { SQL } from "drizzle-orm";
import { PgDialect } from "drizzle-orm/pg-core";
import { describe, expect, it } from "vitest";
import {
  heldImportResult,
  type ImportPlan,
  importCellarItemId,
  importWrittenBefore,
} from "./cellar-import.ts";
import type { DbOrTx } from "./db.ts";
import { ARCS } from "./item-arcs.ts";

const CELLAR = "11111111-1111-4111-8111-111111111111";
const IMPORT = "22222222-2222-4222-8222-222222222222";
const WINE = "33333333-3333-4333-8333-333333333333";
const BEER = "44444444-4444-4444-8444-444444444444";

const id = (row: number, n: number) =>
  importCellarItemId(CELLAR, IMPORT, row, n);

type Held = { readonly id: string; readonly item: "WINE" | "BEER" };

/**
 * A `tx` whose select answers the `held` bottles among the ids it is asked
 * for, each naming its item as `cellar_items` does (one arc property set).
 */
const holding = (held: readonly Held[]): DbOrTx =>
  ({
    select: () => ({
      from: () => ({
        where: async () =>
          held.map(({ id, item }) => ({
            id,
            ...ARCS.cellarItems.assign({
              type: item,
              id: item === "WINE" ? WINE : BEER,
            }),
          })),
      }),
    }),
  }) as unknown as DbOrTx;

const wine = (row: number, n: number): Held => ({
  id: id(row, n),
  item: "WINE",
});
const beer = (row: number, n: number): Held => ({
  id: id(row, n),
  item: "BEER",
});

/** Row 0: wine x2; row 1: beer x1; row 2: a draft. */
const plan: ImportPlan = {
  cellarId: CELLAR,
  importId: IMPORT,
  bottles: [
    { id: id(0, 0), rowIndex: 0, item: { type: "WINE", id: WINE } },
    { id: id(0, 1), rowIndex: 0, item: { type: "WINE", id: WINE } },
    { id: id(1, 0), rowIndex: 1, item: { type: "BEER", id: BEER } },
  ],
  result: {
    added: 3,
    toFinish: 1,
    rows: [
      {
        rowIndex: 0,
        cellarItemId: id(0, 0),
        cellarItemIds: [id(0, 0), id(0, 1)],
        draftId: null,
      },
      {
        rowIndex: 1,
        cellarItemId: id(1, 0),
        cellarItemIds: [id(1, 0)],
        draftId: null,
      },
      { rowIndex: 2, cellarItemId: null, cellarItemIds: [], draftId: "d-2" },
    ],
  },
};

const notAdded = (rowIndex: number) => ({
  rowIndex,
  cellarItemId: null,
  cellarItemIds: [],
  draftId: null,
});

describe("heldImportResult (F-62, F-75)", () => {
  it("names no bottle for a row the first try never wrote (picked after a failure)", async () => {
    const result = await heldImportResult(
      holding([wine(0, 0), wine(0, 1)]),
      plan,
    );
    expect(result).toEqual({
      added: 2,
      toFinish: 1,
      rows: [
        {
          rowIndex: 0,
          cellarItemId: id(0, 0),
          cellarItemIds: [id(0, 0), id(0, 1)],
          draftId: null,
        },
        notAdded(1),
        { rowIndex: 2, cellarItemId: null, cellarItemIds: [], draftId: "d-2" },
      ],
    });
  });

  it("names a row's first held bottle when an earlier one was removed", async () => {
    const result = await heldImportResult(
      holding([{ id: id(0, 1).toUpperCase(), item: "WINE" }, beer(1, 0)]),
      plan,
    );
    expect(result.added).toBe(2);
    expect(result.rows.map((row) => row.cellarItemId)).toEqual([
      id(0, 1),
      id(1, 0),
      null,
    ]);
  });

  it("answers the plan unchanged when every bottle is held as sent", async () => {
    expect(
      await heldImportResult(
        holding([wine(0, 0), wine(0, 1), beer(1, 0)]),
        plan,
      ),
    ).toEqual(plan.result);
  });

  it("F-75: a quantity raised after the first try is not added", async () => {
    // The first try wrote row 0 as x1; the page now sends x2.
    const result = await heldImportResult(
      holding([wine(0, 0), beer(1, 0)]),
      plan,
    );
    expect(result.added).toBe(1);
    expect(result.rows[0]).toEqual(notAdded(0));
  });

  it("F-75: a quantity lowered after the first try is not added", async () => {
    const result = await heldImportResult(
      holding([wine(0, 0), wine(0, 1), wine(0, 2), beer(1, 0)]),
      plan,
    );
    expect(result.added).toBe(1);
    expect(result.rows[0]).toEqual(notAdded(0));
  });

  it("F-75: a row whose match changed after the first try is not added", async () => {
    // Row 1 was sent as the wine; it now sends the beer.
    const result = await heldImportResult(
      holding([wine(0, 0), wine(0, 1), { id: id(1, 0), item: "WINE" }]),
      plan,
    );
    expect(result.added).toBe(2);
    expect(result.rows[1]).toEqual(notAdded(1));
  });

  it("F-75: a row unmatched after its bottle was written opens no draft", async () => {
    // Row 2 was sent matched; it now sends no match.
    const result = await heldImportResult(
      holding([wine(0, 0), wine(0, 1), beer(1, 0), wine(2, 0)]),
      plan,
    );
    expect(result.toFinish).toBe(0);
    expect(result.rows[2]).toEqual(notAdded(2));
  });
});

describe("importWrittenBefore (R-242)", () => {
  /** A read answers the held bottles among the ids its query asks for. */
  const reading = (held: readonly string[]): DbOrTx => {
    const answer = (where: unknown) => {
      const { params } = new PgDialect().sqlToQuery(where as SQL);
      return params.filter((id) => held.includes(String(id)));
    };
    return {
      select: () => ({
        from: () => ({
          where: (where: unknown) => ({
            limit: async () => answer(where).map((id) => ({ id })),
          }),
        }),
      }),
    } as unknown as DbOrTx;
  };
  /** Every row sent as a draft, as Type it's Close sends them. */
  const drafts: ImportPlan = {
    ...plan,
    bottles: [],
    result: {
      added: 0,
      toFinish: 2,
      rows: [0, 1].map((rowIndex) => ({
        rowIndex,
        cellarItemId: null,
        cellarItemIds: [],
        draftId: `d-${rowIndex}`,
      })),
    },
  };

  it("sees a bottle a row wrote before it was sent as a draft, at any place in its run", async () => {
    expect(await importWrittenBefore(reading([id(1, 0)]), drafts)).toBe(true);
    expect(await importWrittenBefore(reading([id(1, 98)]), drafts)).toBe(true);
  });

  it("is false when neither a bottle nor a draft is held", async () => {
    expect(await importWrittenBefore(reading([]), drafts)).toBe(false);
    expect(await importWrittenBefore(reading([id(5, 0)]), drafts)).toBe(false);
  });
});
