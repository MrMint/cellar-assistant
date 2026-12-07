/**
 * F-25 (W-20): the Me hub's reads (and every server read) go through
 * `getApiToken()` / `getServerSession()` in `lib/api/auth-server.ts`. Under
 * Cache Components a prerender resolves `headers()` but refuses `Date.now()`
 * and rejects `fetch()` once it completes, so both must wait for the request
 * (`connection()`) before touching the cookie's clock or the network. Here
 * `connection()` is a promise the test holds: until it resolves, neither
 * read may look at the request's cookies or fetch anything.
 */
import { mock } from "bun:test";
import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, test } from "node:test";
import * as nextServer from "next/server";

let release: () => void = () => {};
let connected = new Promise<void>(() => {});
let headerReads = 0;
let fetches = 0;

mock.module("next/server", () => ({
  ...nextServer,
  connection: () => connected,
}));
mock.module("next/headers", () => ({
  headers: async () => {
    headerReads += 1;
    return new Headers({ cookie: "better-auth.session_token=abc" });
  },
}));

const realFetch = globalThis.fetch;
const realRuntime = process.env.NEXT_RUNTIME;

const tick = () => new Promise((resolve) => setTimeout(resolve, 5));

describe("auth reads wait for the request (F-25)", () => {
  beforeEach(() => {
    process.env.NEXT_RUNTIME = "nodejs";
    headerReads = 0;
    fetches = 0;
    connected = new Promise<void>((resolve) => {
      release = resolve;
    });
    globalThis.fetch = (async () => {
      fetches += 1;
      return new Response(null, { status: 401 });
    }) as unknown as typeof fetch;
  });
  afterEach(() => {
    globalThis.fetch = realFetch;
    if (realRuntime === undefined) delete process.env.NEXT_RUNTIME;
    else process.env.NEXT_RUNTIME = realRuntime;
  });

  test("getApiToken reads no cookie, clock or network before connection()", async () => {
    const { getApiToken } = await import("@/lib/api/auth-server");
    const token = getApiToken().catch(() => null);
    await tick();
    assert.equal(headerReads, 0, "read the request before connection()");
    assert.equal(fetches, 0, "fetched before connection()");
    release();
    await token;
    assert.equal(headerReads, 1);
  });

  test("getServerSession fetches nothing before connection()", async () => {
    const { getServerSession } = await import("@/lib/api/auth-server");
    const session = getServerSession().catch(() => null);
    await tick();
    assert.equal(headerReads, 0, "read the request before connection()");
    assert.equal(fetches, 0, "fetched before connection()");
    release();
    await session;
    assert.equal(headerReads, 1);
  });
});
