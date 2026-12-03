/**
 * F-145: the whole cellar is read, with no 2000 cap; C4: in two rounds.
 */
import { mock } from "bun:test";
import assert from "node:assert/strict";
import { describe, test } from "node:test";

const PAGES = 25;
const calls: { after: string | null; offset: number | null }[] = [];
mock.module("@/lib/api/urql-server", () => ({
  apiServerQuery: async (
    _query: unknown,
    variables: { after: string | null; offset: number | null },
  ) => {
    calls.push({ after: variables.after, offset: variables.offset });
    const at = variables.offset ?? 0;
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
  test("reads past 20 pages, page 1 then the rest by offset", async () => {
    const result = await loadWholeCellar("c1", {
      search: "",
      status: "in-cellar",
    });
    assert.equal(calls.length, PAGES);
    assert.deepEqual(calls[0], { after: null, offset: null });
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
});
