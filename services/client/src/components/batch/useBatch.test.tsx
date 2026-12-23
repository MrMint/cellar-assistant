/** `useBatch` over the real client and a stubbed transport (LB17). */
import { mock } from "bun:test";
import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, test } from "node:test";
import { GlobalRegistrator } from "@happy-dom/global-registrator";

GlobalRegistrator.register({ url: "http://localhost/" });
(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;
let refreshed = 0;
mock.module("next/navigation", () => ({
  useRouter: () => ({ refresh: () => {} }),
}));
mock.module("@/lib/cache/invalidate-pages", () => ({
  invalidatePages: async () => {
    refreshed += 1;
  },
}));

const { act } = await import("react");
const { createRoot } = await import("react-dom/client");
const { Provider } = await import("urql");
const { makeApiClient } = await import("@/lib/api/urql-client");
const { useBatch } = await import("./useBatch");
const { batchOf } = await import("./fixture");
type BatchView = import("./batch-words").BatchView;

/** The batch as the server has it, and whether it answers. */
let server: BatchView | null = null;
let offline = false;
let refuse: string | null = null;
let sent: { name: string; variables: Record<string, unknown> }[] = [];
const wire = (batch: BatchView | null) =>
  batch && {
    __typename: "BottleBatch",
    finishedAt: null,
    drinksTotal: 0,
    drinksDone: 0,
    draftsMade: 0,
    checkInId: null,
    ...batch,
    cellars: {
      __typename: "BatchCellarConnection",
      edges: batch.cellars.map(({ cellar, bottles }) => ({
        __typename: "BatchCellarEdge",
        node: {
          __typename: "BatchCellar",
          bottles,
          cellar: cellar && { __typename: "Cellar", ...cellar },
        },
      })),
    },
  };
const transport = (async (_url: unknown, init: { body: string }) => {
  const { query, variables } = JSON.parse(init.body);
  const name = /(?:query|mutation)\s+(\w+)/.exec(query)?.[1] ?? "";
  sent.push({ name, variables });
  if (offline) throw new TypeError("Failed to fetch");
  const data =
    name === "BottleBatch"
      ? { bottleBatch: wire(server) }
      : {
          answer:
            refuse === null
              ? wire(server)
              : {
                  __typename: "ConflictError",
                  code: "CONFLICT",
                  reason: refuse,
                  retryAt: null,
                  message: "no",
                },
        };
  return new Response(JSON.stringify({ data }), {
    status: 200,
    headers: { "content-type": "application/json" },
  });
}) as unknown as typeof fetch;

let root: ReturnType<typeof createRoot>;
let seen: ReturnType<typeof useBatch>;
function Probe({ id }: { id: string | null }) {
  seen = useBatch(id);
  return null;
}
const settle = () =>
  act(async () => {
    await new Promise((r) => setTimeout(r, 20));
  });
const open = async (id: string | null = "batch-1") => {
  const { client } = makeApiClient({ fetch: transport });
  await act(async () =>
    root.render(
      <Provider value={client}>
        <Probe id={id} />
      </Provider>,
    ),
  );
  await settle();
};

const real = { set: globalThis.setInterval, clear: globalThis.clearInterval };
const timers = new Map<number, () => void>();
const tick = async () => {
  await act(async () => {
    for (const run of [...timers.values()]) run();
  });
  await settle();
};
const calls = () => sent.map(({ name }) => name);

beforeEach(() => {
  server = null;
  offline = false;
  refuse = null;
  refreshed = 0;
  sent = [];
  timers.clear();
  let next = 0;
  globalThis.setInterval = ((run: () => void) => {
    next += 1;
    timers.set(next, run);
    return next;
  }) as unknown as typeof setInterval;
  globalThis.clearInterval = ((id: number) => {
    timers.delete(id);
  }) as unknown as typeof clearInterval;
  root = createRoot(document.createElement("div"));
});
afterEach(async () => {
  await act(async () => root.unmount());
  globalThis.setInterval = real.set;
  globalThis.clearInterval = real.clear;
});

describe("useBatch", () => {
  test("follows it to its end, then refreshes the pages once", async () => {
    server = batchOf({ status: "RUNNING", bottlesDone: 26 });
    await open();
    assert.equal(seen.batch?.bottlesDone, 26);
    assert.equal(seen.batch?.cellars[0]?.cellar?.name, "Home Cellar");
    server = batchOf({ status: "RUNNING", bottlesDone: 90 });
    await tick();
    assert.equal(seen.batch?.bottlesDone, 90);
    assert.equal(refreshed, 0);
    server = batchOf();
    await tick();
    assert.equal(seen.batch?.status, "COMPLETED");
    assert.equal(timers.size, 0);
    assert.equal(refreshed, 1);
  });

  test("a poll that fails keeps the last one and asks again", async () => {
    server = batchOf({ status: "RUNNING", bottlesDone: 26 });
    await open();
    offline = true;
    await tick();
    assert.equal(seen.batch?.bottlesDone, 26);
    assert.equal(timers.size, 1);
    offline = false;
    server = batchOf();
    await tick();
    assert.equal(seen.batch?.status, "COMPLETED");
  });

  test("Stop answers with it stopped, and polling ends", async () => {
    server = batchOf({ status: "RUNNING", bottlesDone: 26 });
    await open();
    server = batchOf({ status: "STOPPED", bottlesDone: 30 });
    await act(() => seen.stop());
    await settle();
    assert.equal(seen.batch?.status, "STOPPED");
    assert.deepEqual([seen.busy, seen.problem, timers.size], [null, null, 0]);
    assert.equal(refreshed, 1);
  });

  test("Undo that is over in one answer refreshes the pages too", async () => {
    server = batchOf();
    await open();
    assert.equal(refreshed, 0);
    server = batchOf({ status: "UNDONE", bottlesDone: 0, bottlesUndone: 402 });
    await act(() => seen.undo());
    await settle();
    assert.equal(seen.batch?.status, "UNDONE");
    assert.equal(refreshed, 1);
  });

  test("resume asks for the failed ones only when they are what is left", async () => {
    server = batchOf({ status: "STOPPED", bottlesDone: 248 });
    await open();
    await act(() => seen.resume());
    server = batchOf({ bottlesDone: 347, bottlesFailed: 55 });
    await open();
    await act(() => seen.resume());
    assert.deepEqual(
      sent
        .filter(({ name }) => name === "ResumeBatch")
        .map(({ variables }) => variables.retryFailed),
      [false, true],
    );
  });

  test("a refusal is said, and the batch is read as it is", async () => {
    server = batchOf();
    await open();
    refuse = "BATCH_EXPIRED";
    await act(() => seen.undo());
    await settle();
    assert.equal(seen.problem, "Too late to undo. It’s been over a day.");
    assert.equal(seen.failure?.reason, "BATCH_EXPIRED");
    assert.equal(calls().at(-1), "BottleBatch");
    assert.equal(seen.batch?.status, "COMPLETED");
  });

  test("none, and one that is gone", async () => {
    await open(null);
    assert.deepEqual([seen.batch, seen.loading, sent.length], [null, false, 0]);
    await open("old");
    assert.deepEqual([seen.batch, seen.loading], [null, false]);
    assert.equal(timers.size, 0);
  });
});
