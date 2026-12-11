/**
 * FR-6 (WALK-B-19): `/top-rated` was the in-shell not-found; it now
 * redirects to `/rankings`, and Lists stays lit for it (`nav.ts`).
 */
import { mock } from "bun:test";
import assert from "node:assert/strict";
import { describe, test } from "node:test";

const redirects: string[] = [];
mock.module("next/navigation", () => ({
  redirect: (href: string) => {
    redirects.push(href);
    throw new Error("NEXT_REDIRECT");
  },
}));

const { default: TopRatedPage } = await import("./page");
const { litTab } = await import("@/components/app/nav");

describe("/top-rated (FR-6)", () => {
  test("redirects to /rankings", () => {
    assert.throws(() => TopRatedPage(), /NEXT_REDIRECT/);
    assert.deepEqual(redirects, ["/rankings"]);
  });

  test("lights Lists, as /rankings does", () => {
    assert.equal(litTab("/top-rated"), "lists");
    assert.equal(litTab("/rankings"), "lists");
  });
});
