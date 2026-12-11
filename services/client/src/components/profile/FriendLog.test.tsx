/**
 * F-53 (WALK-B-9): a friend's Recent list said "E2 Tea · Nov 29" three
 * times with no verb. Bare check-ins of one drink on one day now read as
 * one card, "Checked in 3 times", as /activity groups them; every card has
 * its verb.
 */
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import type { ProfileLogRow } from "./adapter";
import { groupLogRows, logVerb } from "./FriendLog";

const log = (id: string, over: Partial<ProfileLogRow> = {}): ProfileLogRow => ({
  id,
  createdAt: "2026-11-29T18:00:00.000Z",
  kind: "item",
  title: "E2 Tea",
  href: "/teas/t1",
  itemType: "TEA",
  score: null,
  note: null,
  tags: [],
  context: "",
  ...over,
});

describe("a friend's Recent groups repeats and says what they did (F-53)", () => {
  test("three bare check-ins of one drink that day are one card", () => {
    const groups = groupLogRows([log("a"), log("b"), log("c")]);
    assert.equal(groups.length, 1);
    assert.equal(groups[0]?.row.id, "a", "the newest leads");
    assert.equal(
      logVerb(groups[0] ?? { row: log("x"), times: 0 }),
      "Checked in 3 times",
    );
  });

  test("one check-in, one verb; a recipe says Made it", () => {
    assert.equal(logVerb({ row: log("a"), times: 1 }), "Checked in");
    assert.equal(
      logVerb({ row: log("r", { kind: "recipe" }), times: 1 }),
      "Made it",
    );
  });

  test("a log with stars, a note or flavours keeps its own card", () => {
    for (const over of [
      { score: 4 },
      { note: "Grassy" },
      { tags: ["smoky"] },
    ] as Partial<ProfileLogRow>[]) {
      assert.equal(groupLogRows([log("a"), log("b", over)]).length, 2);
    }
  });

  test("another day, drink, place or one between keeps them apart", () => {
    assert.equal(
      groupLogRows([
        log("a"),
        log("b", { createdAt: "2026-11-28T18:00:00.000Z" }),
      ]).length,
      2,
    );
    assert.equal(
      groupLogRows([log("a"), log("b", { title: "Sencha" })]).length,
      2,
    );
    assert.equal(
      groupLogRows([log("a"), log("b", { context: "at Cork & Barrel" })])
        .length,
      2,
    );
    assert.equal(
      groupLogRows([log("a"), log("b", { title: "Sencha" }), log("c")]).length,
      3,
    );
  });
});
