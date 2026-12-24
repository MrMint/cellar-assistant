/**
 * R-565: a cellar list that fails, or never answers, is told from one with no
 * cellar in it, and asking again really asks again.
 */

import { mock } from "bun:test";
import assert from "node:assert/strict";
import { afterEach, test } from "node:test";
import { GlobalRegistrator } from "@happy-dom/global-registrator";

GlobalRegistrator.register({ url: "http://localhost/" });
(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;
mock.module("next/navigation", () => ({ usePathname: () => "/" }));

const { act, createElement } = await import("react");
const { createRoot } = await import("react-dom/client");
const { Client, Provider, fetchExchange } = await import("urql");
const { rememberLastCellar, useWhereCellarsRead, useWhereOf } =
  await import("./where");

const cellar = (id: string, name: string, createdAt: string) => ({
  node: {
    __typename: "Cellar",
    id,
    name,
    createdById: "me",
    coOwnerIds: [],
    createdAt,
    itemCount: 0,
    itemCounts: {},
    coOwners: { edges: [] },
  },
});
const LIST = {
  me: { __typename: "User", id: "me" },
  myCellars: {
    __typename: "CellarConnection",
    edges: [
      cellar("home", "Home Cellar", "2026-01-01"),
      cellar("basement", "Basement", "2026-02-01"),
    ],
  },
};
type Reply = "hangs" | "fails" | "none" | "lists";
let seen: ReturnType<typeof useWhereCellarsRead> | undefined;
/** Each render that read as an account with no cellar. */
let saidNone = 0;
let root: ReturnType<typeof createRoot> | undefined;
let asked = 0;
let reply: Reply = "lists";

const timers = globalThis.setTimeout;
const wait = (ms = 30) =>
  act(async () => {
    await new Promise((resolve) => timers(resolve, ms));
  });
/** Waits of 15 s end in 60 ms. */
const hurry = () => {
  globalThis.setTimeout = ((fn: () => void, ms?: number) =>
    timers(fn, ms === 15_000 ? 60 : ms)) as typeof setTimeout;
};
const Probe = () => {
  seen = useWhereCellarsRead();
  if (seen.cellars?.length === 0 && !seen.failed) saidNone += 1;
  return null;
};
const open = async (Shown: () => null = Probe) => {
  asked = 0;
  saidNone = 0;
  const client = new Client({
    url: "http://localhost/api/graphql",
    exchanges: [fetchExchange],
    preferGetMethod: false,
    fetch: (async () => {
      asked += 1;
      if (reply === "hangs") return await new Promise<Response>(() => {});
      if (reply === "fails") throw new TypeError("Failed to fetch");
      const data =
        reply === "none"
          ? { ...LIST, myCellars: { ...LIST.myCellars, edges: [] } }
          : LIST;
      return new Response(JSON.stringify({ data }), {
        headers: { "content-type": "application/json" },
      });
    }) as unknown as typeof fetch,
  });
  root = createRoot(document.createElement("div"));
  await act(async () =>
    root?.render(
      createElement(Provider, { value: client }, createElement(Shown)),
    ),
  );
  await wait();
};
afterEach(async () => {
  await act(async () => root?.unmount());
  globalThis.setTimeout = timers;
});

test("an account with no cellar has not failed", async () => {
  reply = "none";
  await open();
  assert.deepEqual(seen?.cellars, []);
  assert.equal(seen?.failed, false);
});

test("a failed read says so, and Try again asks again", async () => {
  reply = "fails";
  await open();
  assert.equal(seen?.failed, true);
  reply = "lists";
  await act(async () => seen?.retry());
  await wait();
  assert.equal(seen?.failed, false);
  assert.equal(seen?.cellars?.[0]?.id, "home");
  assert.equal(saidNone, 0, "not known yet is not no cellar");
});

test("one that never answers fails, and the next is a new request", async () => {
  hurry();
  reply = "hangs";
  await open();
  assert.equal(seen?.cellars, null);
  await wait(50);
  assert.equal(seen?.failed, true);
  reply = "lists";
  const before = asked;
  await act(async () => seen?.retry());
  await wait();
  assert.ok(asked > before, "it only joined the read that hangs");
  assert.equal(seen?.cellars?.[0]?.id, "home");
  assert.equal(seen?.failed, false);
});

test("R-589: where you are answers with the list Try again asked for", async () => {
  window.localStorage.clear();
  rememberLastCellar("basement");
  const renders: [string | undefined, string | undefined][] = [];
  const Both = () => {
    seen = useWhereCellarsRead();
    const where = useWhereOf(seen.cellars);
    renders.push([seen.cellars?.[0]?.id, where.cellarId]);
    return null;
  };
  reply = "fails";
  await open(Both);
  assert.equal(seen?.failed, true);
  reply = "lists";
  await act(async () => seen?.retry());
  await wait();
  assert.deepEqual(
    renders.filter(([list]) => list !== undefined).at(0),
    ["home", "basement"],
    "the photos start in the render the list arrives in",
  );
});
