/**
 * The post-write refresh: a Server Action that empties the whole client
 * router cache (so no tab in the 30 s `staleTimes` window shows its
 * pre-write state), falling back to the router's own refresh of the current
 * page when the action cannot run. Always a macrotask after the caller.
 */
import { mock } from "bun:test";
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { renderToStaticMarkup } from "react-dom/server";

let refreshes = 0;
let invalidations = 0;
let actionFails = false;
mock.module("next/navigation", () => ({
  useRouter: () => ({
    refresh: () => {
      refreshes += 1;
    },
  }),
}));
mock.module("@/lib/cache/invalidate-pages", () => ({
  invalidatePages: async () => {
    invalidations += 1;
    if (actionFails) throw new Error("offline");
  },
}));

const { useBackgroundRefresh } = await import("./useBackgroundRefresh");

function runOnce(): void {
  function Probe() {
    useBackgroundRefresh()();
    return null;
  }
  renderToStaticMarkup(<Probe />);
}
const later = () => new Promise((resolve) => setTimeout(resolve, 5));

describe("useBackgroundRefresh", () => {
  test("invalidates every cached page, after the caller, with no second refresh", async () => {
    refreshes = 0;
    invalidations = 0;
    actionFails = false;
    runOnce();
    assert.equal(invalidations, 0, "never inside the writer's own transition");
    await later();
    assert.equal(invalidations, 1);
    assert.equal(refreshes, 0, "the action's response already re-rendered");
  });

  test("when the action cannot run, the current page still refreshes", async () => {
    refreshes = 0;
    invalidations = 0;
    actionFails = true;
    runOnce();
    await later();
    assert.equal(invalidations, 1);
    assert.equal(refreshes, 1);
  });
});
