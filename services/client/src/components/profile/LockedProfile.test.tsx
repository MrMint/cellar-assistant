/**
 * F-162 (A113, L5): desktop shows Back, not a breadcrumb trail, and AppBar
 * ignores `breadcrumbs`; the locked profile no longer passes one.
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, test } from "node:test";

const source = readFileSync(
  new URL("./LockedProfile.tsx", import.meta.url),
  "utf8",
);

describe("LockedProfile's app bar (F-162)", () => {
  test("passes no retired breadcrumbs", () => {
    assert.doesNotMatch(source, /breadcrumbs=/);
  });
});
