/**
 * V3-35: a prerender that stops at one of Me's reads throws Next's own
 * signal, which was caught and logged as a failed read. The signal goes on to
 * Next; a real failure is still caught and logged, and the hub still renders.
 */
import { mock } from "bun:test";
import assert from "node:assert/strict";
import { afterEach, describe, test } from "node:test";
import { BailoutToCSRError } from "next/dist/shared/lib/lazy-dynamic/bailout-to-csr";

let failure: Error = new Error("unset");
mock.module("@/lib/api/urql-server", () => ({
  apiServerQuery: () => Promise.reject(failure),
}));
mock.module("@/utilities/auth-server", () => ({
  getServerUser: async () => ({ id: "u1" }),
}));
mock.module("@/components/user/MeHub", () => ({ MeHub: () => null }));
mock.module("./MeBack", () => ({ MeBack: () => null }));

const { default: MePage } = await import("./page");

const realError = console.error;
const logged: unknown[] = [];
afterEach(() => {
  console.error = realError;
  logged.length = 0;
});
const run = () => {
  console.error = (...args: unknown[]) => logged.push(args[0]);
  return MePage();
};

describe("Me's reads (V3-35)", () => {
  test("Next's own signal goes on to Next, unlogged", async () => {
    failure = new BailoutToCSRError("test");
    await assert.rejects(run(), (error) => error === failure);
    assert.deepEqual(logged, []);
  });

  test("a failed read is logged, and Me still renders", async () => {
    failure = new Error("the API is down");
    assert.ok(await run());
    assert.equal(logged.length, 3);
  });
});
