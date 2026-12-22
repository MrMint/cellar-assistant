/**
 * F-183 (RV1-6, FR-1): Home's section-head actions (Open See all, Near Map,
 * Activity See all, Search's View all on map) and Search's per-section See
 * all keep a 3:1 edge-2 outline, as #914 did for Cellars' See all.
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, test } from "node:test";
import { SEE_ALL_CLASS } from "./HomeLayout";

describe("worded section actions keep a 3:1 outline (F-183)", () => {
  test("SEE_ALL_CLASS carries border border-edge-2", () => {
    assert.match(SEE_ALL_CLASS, /\bborder border-edge-2\b/);
    // DESK-38: plain ink, as Cellars draws it.
    assert.match(SEE_ALL_CLASS, /\btext-ink(?!-)/);
  });

  test("Search's See all (QUIET_LINK) carries border border-edge-2", () => {
    const text = readFileSync(
      new URL("../search/SearchSections.tsx", import.meta.url),
      "utf8",
    );
    const at = text.indexOf("const QUIET_LINK =");
    assert.ok(at >= 0, "QUIET_LINK not found");
    const decl = text.slice(at, text.indexOf(";", at));
    assert.match(decl, /\bborder border-edge-2\b/, decl);
  });
});
