/**
 * `home-drop`'s one write decision: which cellar a dropped photo is read
 * into. Only a cellar the viewer may add to is ever named; one you are "at"
 * that is not among them (somebody else's, a stale id) falls back to your
 * home cellar (FR-27), and with no cellar you may add to there is no drop.
 */
import { mock } from "bun:test";
import assert from "node:assert/strict";
import { describe, test } from "node:test";

mock.module("next/navigation", () => ({
  useRouter: () => ({ push: () => {}, replace: () => {}, refresh: () => {} }),
  usePathname: () => "/",
  useSearchParams: () => new URLSearchParams(),
}));

const { dropCellar } = await import("./HomeDrop");

const cellar = (id: string, home = false) => ({
  id,
  name: `Cellar ${id}`,
  itemCount: 3,
  noun: "items" as const,
  with: [],
  home,
});

const mine = [cellar("c-home", true), cellar("c-bar")];

describe("dropCellar (MC-captures on Home)", () => {
  test("the cellar you are at, when it is one you may add to", () => {
    assert.equal(dropCellar(mine, "c-bar")?.id, "c-bar");
  });

  test("at no cellar: your home cellar (FR-27)", () => {
    assert.equal(dropCellar(mine, undefined)?.id, "c-home");
  });

  test("a cellar id you may not add to is never the target (wrong cellar)", () => {
    assert.equal(dropCellar(mine, "c-someone-elses")?.id, "c-home");
  });

  test("no cellar you may add to: no drop at all (a write that should not happen)", () => {
    assert.equal(dropCellar([], "c-someone-elses"), null);
    assert.equal(dropCellar([], undefined), null);
  });

  test("no home cellar and nowhere you are: no drop", () => {
    assert.equal(dropCellar([cellar("c-bar")], undefined), null);
  });
});
