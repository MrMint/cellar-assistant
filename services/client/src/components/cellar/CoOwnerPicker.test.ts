/**
 * The Co-owners chevron row (CEL-14) reads who is chosen; the people step
 * toggles one friend per tap.
 */
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { coOwnerSummary, toggleCoOwner } from "./CoOwnerPicker";

const friends = [
  { id: "u1", displayName: "Ada", avatarUrl: "" },
  { id: "u2", displayName: "Bo", avatarUrl: "" },
  { id: "u3", displayName: "Cy", avatarUrl: "" },
];

describe("Co-owners row", () => {
  test("None when nobody is chosen", () => {
    assert.equal(coOwnerSummary(friends, []), "None");
  });

  test("the chosen names, in the list's order", () => {
    assert.equal(coOwnerSummary(friends, ["u3", "u1"]), "Ada, Cy");
  });

  test("an id with no friend to name is left out, never shown raw", () => {
    assert.equal(coOwnerSummary(friends, ["gone"]), "None");
    assert.equal(coOwnerSummary(friends, ["gone", "u2"]), "Bo");
  });
});

describe("people step", () => {
  test("a tap turns a friend on, another turns them off", () => {
    assert.deepEqual(toggleCoOwner([], "u1"), ["u1"]);
    assert.deepEqual(toggleCoOwner(["u1", "u2"], "u1"), ["u2"]);
    assert.deepEqual(toggleCoOwner(["u2"], "u3"), ["u2", "u3"]);
  });
});
