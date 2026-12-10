/**
 * F-172 (F-162): the person pages lost their breadcrumbs (L5, A113), so the
 * crumbs helper went with them: the header module exports only the header.
 */
import assert from "node:assert/strict";
import { describe, test } from "node:test";

const header = await import("./ProfileHeader");

describe("ProfileHeader's exports (F-172)", () => {
  test("no breadcrumb helper is left behind", () => {
    assert.deepEqual(Object.keys(header).sort(), ["ProfileHeader"]);
  });
});
