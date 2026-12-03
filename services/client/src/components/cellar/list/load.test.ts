/**
 * F-145: the whole cellar is read, with no 2000 cap; C4: in two rounds.
 * FR-1: page 1's document has no `offset`, and an API that does not know
 * `offset` still gives every row, by the cursor walk.
 */
import { mock } from "bun:test";
import assert from "node:assert/strict";
import { beforeEach, describe, test } from "node:test";

type Document = {
  definitions?: {
    kind?: string;
    name?: { value?: string };
    variableDefinitions?: { variable: { name: { value: string } } }[];
  }[];
};
type Call = {
  operation: string;
  variables: string[];
  after: string | null;
  offset: number | null;
};

const PAGES = 25;
const calls: Call[] = [];
/** Whether the fake API knows `itemGroups(offset:)`. */
let apiHasOffset = true;

const operationOf = (document: Document) =>
  document.definitions?.find((d) => d.kind === "OperationDefinition");

mock.module("@/lib/api/urql-server", () => ({
  apiServerQuery: async (
    document: Document,
    variables: { after?: string | null; offset?: number | null },
  ) => {
    const operation = operationOf(document);
    const declared = (operation?.variableDefinitions ?? []).map(
      (definition) => definition.variable.name.value,
    );
    calls.push({
      operation: operation?.name?.value ?? "",
      variables: declared,
      after: variables.after ?? null,
      offset: variables.offset ?? null,
    });
    if (!apiHasOffset && declared.includes("offset")) {
      throw new Error(
        'GraphQL query failed: Unknown argument "offset" on field "Cellar.itemGroups".',
      );
    }
    const at =
      variables.offset ??
      (variables.after ? Number(variables.after.slice(1)) + 100 : 0);
    const last = at === (PAGES - 1) * 100;
    return {
      cellar: {
        __typename: "Cellar",
        itemGroups: {
          totalCount: PAGES * 100,
          bottleCount: PAGES * 100 + 7,
          edges: [],
          pageInfo: {
            hasNextPage: !last,
            endCursor: `c${at}`,
          },
        },
      },
    };
  },
}));

const { loadWholeCellar } = await import("./load");

describe("loadWholeCellar (F-145, C4)", () => {
  beforeEach(() => {
    calls.length = 0;
  });

  test("reads past 20 pages, page 1 then the rest by offset", async () => {
    apiHasOffset = true;
    const result = await loadWholeCellar("c1", {
      search: "",
      status: "in-cellar",
    });
    assert.equal(calls.length, PAGES);
    assert.equal(calls[0]?.operation, "GetCellarList");
    assert.equal(calls[0]?.after, null);
    assert.ok(!calls[0]?.variables.includes("offset"));
    assert.deepEqual(
      calls.slice(1).map((call) => call.offset),
      Array.from({ length: PAGES - 1 }, (_, index) => (index + 1) * 100),
    );
    assert.ok(calls.every((call) => call.after === null));
    assert.equal(result.ok, true);
    if (result.ok) {
      assert.equal(result.capped, false);
      assert.equal(result.bottleCount, PAGES * 100 + 7);
    }
  });

  test("FR-1: an API without `offset` still gives every page", async () => {
    apiHasOffset = false;
    const result = await loadWholeCellar("c1", {
      search: "",
      status: "in-cellar",
    });
    assert.equal(result.ok, true);
    assert.ok(!calls[0]?.variables.includes("offset"));
    const walked = calls.filter((call) => !call.variables.includes("offset"));
    assert.deepEqual(
      walked.map((call) => call.after),
      [null, ...Array.from({ length: PAGES - 1 }, (_, i) => `c${i * 100}`)],
    );
    if (result.ok) assert.equal(result.bottleCount, PAGES * 100 + 7);
  });
});
