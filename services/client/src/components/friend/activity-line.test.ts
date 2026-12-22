import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { friendActivityLine } from "./activity-line";

const now = Date.parse("2026-11-20T12:00:00Z");
const base = {
  occurredAt: "2026-11-20T10:00:00Z",
  rank: null,
  place: null,
  item: { name: "Demo Valley Pinot" },
};

describe("friendActivityLine (F-51)", () => {
  test("a ranking names the item and its rank, with how long ago", () => {
    assert.equal(
      friendActivityLine({ ...base, kind: "TIER_LISTED", rank: 1 }, now),
      "Ranked Demo Valley Pinot #1 · about 2 hours ago",
    );
  });
  test("a check-in reads Checked in; no clock yet leaves the time off", () => {
    assert.equal(
      friendActivityLine({ ...base, kind: "CHECKED_IN" }, null),
      "Checked in Demo Valley Pinot",
    );
  });
  test("a review reads Rated", () => {
    assert.equal(
      friendActivityLine({ ...base, kind: "REVIEWED" }, null),
      "Rated Demo Valley Pinot",
    );
  });
  test("a drink made from a recipe names the recipe (PEOPLE-15)", () => {
    const made = { ...base, kind: "CHECKED_IN", item: null } as const;
    assert.equal(
      friendActivityLine(
        { ...made, checkIn: { recipe: { name: "Negroni" } } },
        null,
      ),
      "Made Negroni",
    );
    assert.equal(
      friendActivityLine({ ...made, checkIn: { recipe: null } }, null),
      "Made a recipe",
    );
  });
  test("no activity is null", () => {
    assert.equal(friendActivityLine(null, now), null);
  });
});
