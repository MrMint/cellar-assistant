/**
 * All bottles' reads: every page of every cellar, each tile with its cellar;
 * a page that fails is a failed list, never a short one; Finished parts a
 * group into its bottles.
 */
import { mock } from "bun:test";
import assert from "node:assert/strict";
import { beforeEach, describe, test } from "node:test";

type Document = {
  definitions?: { kind?: string; name?: { value?: string } }[];
};
type Variables = Record<string, unknown>;
const calls: { operation: string; variables: Variables }[] = [];
let answer: (operation: string, variables: Variables) => unknown = () => ({});

mock.module("@/lib/api/urql-server", () => ({
  apiServerQuery: async (document: Document, variables: Variables) => {
    const operation =
      document.definitions?.find((d) => d.kind === "OperationDefinition")?.name
        ?.value ?? "";
    calls.push({ operation, variables });
    return answer(operation, variables);
  },
}));
mock.module("./read", () => ({
  listBottleFromNode: (cellarId: string, group: { key: string }) => ({
    key: group.key,
    href: `/cellars/${cellarId}/beers/${group.key}`,
  }),
}));

const { loadAllBottles, loadAllCellars } = await import("./load-all");

const groups = (at: number, total: number) => ({
  totalCount: total,
  bottleCount: total,
  meaning: "NOT_ASKED",
  edges: [
    {
      cursor: `c${at}`,
      node: {
        cellar: { id: `cellar-${at}`, name: `Cellar ${at}` },
        group: { key: `b${at}` },
      },
    },
  ],
  pageInfo: { hasNextPage: at + 100 < total, endCursor: `c${at}` },
});

describe("loadAllBottles", () => {
  beforeEach(() => {
    calls.length = 0;
  });

  test("a thousand groups are ten pages in two rounds, in order", async () => {
    answer = (_operation, { offset }) => ({
      me: { itemGroups: groups(typeof offset === "number" ? offset : 0, 1000) },
    });
    const bottles = await loadAllBottles({ search: " ", status: "in-cellar" });
    assert.equal(calls.length, 10);
    assert.equal(calls[0]?.operation, "AllBottles");
    assert.ok(
      calls.slice(1).every((c) => c.operation === "AllBottlesByOffset"),
    );
    assert.equal(calls[0]?.variables.search, null);
    assert.equal(bottles.length, 10);
    assert.deepEqual(
      [bottles[3]?.where, bottles[3]?.cellar, bottles[3]?.href],
      [
        "Cellar 300",
        { id: "cellar-300", name: "Cellar 300" },
        "/cellars/cellar-300/beers/b300",
      ],
    );
  });

  test("a failed read rejects, so part of the list never passes for all", async () => {
    answer = (_operation, { offset, after }) => {
      if (typeof offset === "number" || typeof after === "string")
        throw new Error("down");
      return { me: { itemGroups: groups(0, 300) } };
    };
    await assert.rejects(loadAllBottles({ search: "", status: "in-cellar" }));
  });
});

test("your cellars, past the first page, in the order they came", async () => {
  answer = (_operation, { after }) => ({
    me: { finished: { bottleCount: 7 } },
    myCellars: {
      __typename: "CellarConnection",
      edges: [
        {
          node:
            after === null ? { id: "z", name: "Z" } : { id: "a", name: "A" },
        },
      ],
      pageInfo: { hasNextPage: after === null, endCursor: "c1" },
    },
  });
  assert.deepEqual(await loadAllCellars(), {
    cellars: [
      { id: "z", name: "Z" },
      { id: "a", name: "A" },
    ],
    finished: 7,
  });
});
