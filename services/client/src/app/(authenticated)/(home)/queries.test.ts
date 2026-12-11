/**
 * F-42 (WALK-A-12): Home's To finish line counts menu matches the way To
 * finish does, each scan's matches summed, not one per scan.
 */
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { menuMatchCount } from "./queries";

const scan = (menuScanId: string, count: number) => ({
  node: { menuScanId, count },
});

describe("menuMatchCount", () => {
  test("one scan holding two matches is two, as To finish says", () => {
    assert.equal(
      menuMatchCount({
        __typename: "ToFinishMenuMatchConnection",
        edges: [scan("s1", 2)],
      }),
      2,
    );
  });

  test("scans' matches add up", () => {
    assert.equal(
      menuMatchCount({
        __typename: "ToFinishMenuMatchConnection",
        edges: [scan("s1", 2), scan("s2", 3)],
      }),
      5,
    );
  });

  test("an error, or nothing read, is none", () => {
    assert.equal(menuMatchCount({ __typename: "ActorError" }), 0);
    assert.equal(menuMatchCount(null), 0);
  });
});
