/**
 * The worker as the browser runs it: `sw.ts` is imported against a stand-in
 * `self`, and its own listeners are called.
 *
 * R-501: Chromium drops a `keepalive` POST sent as the page goes to another
 * address when it has to pass the worker's fetch listener, although the
 * listener never answers it. Only a static route keeps it away from there.
 */
import assert from "node:assert/strict";
import { after, before, describe, test } from "node:test";

const ORIGIN = "https://cellar.example";

type Listener = (event: unknown) => void;
const listeners = new Map<string, Listener>();

const environment = process.env.NODE_ENV;
const GLOBALS = [
  "self",
  "caches",
  "location",
  "registration",
  "addEventListener",
] as const;
const saved = new Map(
  GLOBALS.map((name) => [
    name,
    Object.getOwnPropertyDescriptor(globalThis, name),
  ]),
);
const define = (name: (typeof GLOBALS)[number], value: unknown) =>
  Object.defineProperty(globalThis, name, { configurable: true, value });

/** What the worker asks the browser for as it installs. */
const install = async (canRoute: boolean): Promise<unknown[]> => {
  const rules: unknown[] = [];
  const waits: Promise<unknown>[] = [];
  listeners.get("install")?.({
    waitUntil: (wait: Promise<unknown>) => waits.push(wait),
    ...(canRoute
      ? { addRoutes: async (added: unknown) => void rules.push(added) }
      : {}),
  });
  await Promise.all(waits);
  return rules.flat();
};

/** Whether the worker answers this request itself. */
const answers = (path: string, method: string, mode = "cors"): boolean => {
  let answered = false;
  const request = new Request(new URL(path, ORIGIN), { method });
  Object.defineProperty(request, "mode", { value: mode });
  listeners.get("fetch")?.({
    request,
    waitUntil: () => {},
    respondWith: (response: Promise<unknown>) => {
      answered = true;
      void response.catch(() => {});
    },
  });
  return answered;
};

describe("the service worker", () => {
  before(async () => {
    const cache = {
      keys: async () => [],
      match: async () => undefined,
      put: async () => {},
    };
    const worker = {
      __SW_MANIFEST: [],
      location: new URL("/serwist/sw.js", ORIGIN),
      registration: { scope: `${ORIGIN}/` },
      skipWaiting: () => {},
      addEventListener: (type: string, listener: Listener) => {
        // `navigationPreload` and `clientsClaim` listen for activate too.
        if (type === "install" || type === "fetch") {
          listeners.set(type, listener);
        }
      },
    };
    define("self", worker);
    define("location", worker.location);
    define("registration", worker.registration);
    define("addEventListener", worker.addEventListener);
    define("caches", {
      open: async () => cache,
      match: async () => undefined,
    });
    // Built for production: `defaultCache` is one catch-all outside it.
    process.env.NODE_ENV = "production";
    await import("./sw");
  });

  after(() => {
    process.env.NODE_ENV = environment;
    for (const [name, descriptor] of saved) {
      if (descriptor === undefined) Reflect.deleteProperty(globalThis, name);
      else Object.defineProperty(globalThis, name, descriptor);
    }
  });

  test("R-501: a POST goes to the network without passing the worker", async () => {
    assert.deepEqual(await install(true), [
      { condition: { requestMethod: "POST" }, source: "network" },
    ]);
  });

  test("a browser without static routes installs it all the same", async () => {
    assert.deepEqual(await install(false), []);
  });

  test("it never answers a POST, and still answers pages and files", () => {
    assert.equal(answers("/api/graphql", "POST"), false);
    assert.equal(answers("/cellars", "GET", "navigate"), true);
    assert.equal(answers("/sounds/press.mp3", "GET"), true);
  });
});
