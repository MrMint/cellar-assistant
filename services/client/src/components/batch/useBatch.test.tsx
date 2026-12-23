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
const { useLastBatch, useStoppedBatch } = await import("./useLastBatch");
const { toBatch } = await import("@/lib/api/batch");
const { batchOf } = await import("./fixture");
type BottleBatch = import("@/lib/api/batch").BottleBatch;
type BatchView = import("./batch-words").BatchView;

/** The batch as the server has it, and whether it answers. */
type Served = BatchView & { finishedAt?: string | null };
let server: Served | null = null;
let offline = false;
/** What `me.lastBatch` answers. */
let last: Served | null = null;
/** The stopped ones behind it, newest first. */
let behind: Served[] = [];
let refuse: string | null = null;
let sent: { name: string; variables: Record<string, unknown> }[] = [];
const wire = (batch: Served | null) =>
  batch && {
    __typename: "BottleBatch",
    finishedAt: null,
    drinksTotal: 0,
    drinksDone: 0,
    draftsMade: 0,
    draftsStayed: 0,
    draftsToFinish: 0,
    stayedDraftCellars: { __typename: "BatchCellarConnection", edges: [] },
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
      ? {
          bottleBatch: wire(
            behind.find(({ id }) => id === variables.id) ?? server,
          ),
        }
      : name === "LastBatch"
        ? { me: { __typename: "Viewer", id: "me", lastBatch: wire(last) } }
        : name === "StoppedBatch"
          ? {
              me: {
                __typename: "Viewer",
                id: "me",
                stoppedBatch: wire(
                  behind.find(({ id }) => !variables.except?.includes(id)) ??
                    null,
                ),
              },
            }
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
function Probe({
  id,
  start,
}: {
  id: string | null;
  start?: BottleBatch | null;
}) {
  seen = useBatch(id, { start });
  return null;
}
let line: ReturnType<typeof useLastBatch>;
/** Everything the line was drawn as, in order. */
let drawn: (string | null)[] = [];
function LineProbe({ cellarId }: { cellarId?: string }) {
  line = useLastBatch({ cellarId, actions: ["MOVE"] });
  drawn.push(line.batch && `${line.batch.id} ${line.batch.status}`);
  return null;
}
let stopped: ReturnType<typeof useStoppedBatch>;
function StoppedProbe({
  read,
  start,
}: {
  read: object;
  start?: BottleBatch | null;
}) {
  stopped = useStoppedBatch({ actions: ["IMPORT"], start, last: null, read });
  return null;
}
/** As a write answers it. */
const answered = (batch: Served): BottleBatch =>
  toBatch(wire(batch) as unknown as Parameters<typeof toBatch>[0]);
const settle = () =>
  act(async () => {
    await new Promise((r) => setTimeout(r, 20));
  });
let client: ReturnType<typeof makeApiClient>["client"];
const show = async (node: import("react").ReactNode) => {
  await act(async () =>
    root.render(<Provider value={client}>{node}</Provider>),
  );
  await settle();
};
const open = async (
  id: string | null = "batch-1",
  start?: BottleBatch | null,
) => {
  client = makeApiClient({ fetch: transport }).client;
  await show(<Probe id={id} start={start} />);
};
const openLine = async () => {
  client = makeApiClient({ fetch: transport }).client;
  await show(<LineProbe />);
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
  last = null;
  drawn = [];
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

const running = (over: Partial<Served> = {}) =>
  batchOf({ status: "RUNNING", bottlesDone: 26, ...over });

describe("its end is always found (R-325)", () => {
  test("the first read fails: it starts from the write's answer", async () => {
    offline = true;
    await open("batch-1", answered(running()));
    assert.equal(seen.batch?.bottlesDone, 26);
    assert.equal(timers.size, 1);
    offline = false;
    server = batchOf();
    await tick();
    assert.equal(seen.batch?.status, "COMPLETED");
    assert.deepEqual([timers.size, refreshed], [0, 1]);
  });

  test("the first read fails and nothing is known: asked again, and on return", async () => {
    offline = true;
    await open();
    assert.deepEqual([seen.batch, seen.loading, timers.size], [null, true, 1]);
    offline = false;
    server = batchOf();
    await act(async () => {
      document.dispatchEvent(new Event("visibilitychange"));
    });
    await settle();
    assert.equal(seen.batch?.status, "COMPLETED");
    // It may have ended while it wasn't heard.
    assert.deepEqual([timers.size, refreshed], [0, 1]);
  });

  test("asked for before its write had landed, then answered", async () => {
    await open();
    assert.deepEqual([seen.batch, timers.size], [null, 0]);
    server = batchOf();
    await show(<Probe id="batch-1" start={answered(running())} />);
    assert.equal(seen.batch?.status, "RUNNING");
    await tick();
    assert.equal(seen.batch?.status, "COMPLETED");
    server = null;
    await show(<Probe id="other" start={answered(running())} />);
    assert.deepEqual([seen.batch, timers.size], [null, 0]);
  });

  test("the server has none though its write answered: it stops", async () => {
    await open("batch-1", answered(running()));
    assert.deepEqual([seen.batch, seen.loading, timers.size], [null, false, 0]);
  });
});

describe("what a press came back with (R-327)", () => {
  test("a failed Stop is said until the batch has ended", async () => {
    server = running();
    await open();
    offline = true;
    await act(() => seen.stop());
    await settle();
    assert.equal(seen.problem, "Couldn’t stop. Try again.");
    offline = false;
    server = running({ bottlesDone: 40 });
    await tick();
    assert.equal(seen.problem, "Couldn’t stop. Try again.");
    server = batchOf({ bottlesDone: 399, bottlesFailed: 3 });
    await tick();
    assert.deepEqual([seen.problem, seen.failure], [null, null]);
  });

  test("an Undo whose answer was lost is looked for", async () => {
    server = { ...batchOf(), finishedAt: "2026-12-22T15:13:00Z" };
    await open();
    offline = true;
    await act(() => seen.undo());
    await settle();
    assert.equal(seen.problem, "Couldn’t undo. Try again.");
    assert.equal(timers.size, 1);
    offline = false;
    server = batchOf({ status: "UNDONE", bottlesDone: 0, bottlesUndone: 402 });
    await tick();
    assert.equal(seen.batch?.status, "UNDONE");
    assert.deepEqual([seen.problem, timers.size, refreshed], [null, 0, 1]);
  });

  test("“still going” is said while it goes", async () => {
    server = batchOf({ status: "STOPPED", bottlesDone: 248 });
    await open();
    refuse = "BATCH_RUNNING";
    server = running();
    await act(() => seen.undo());
    await settle();
    assert.equal(seen.batch?.status, "RUNNING");
    assert.equal(seen.problem, "It’s still going. Stop it first.");
    server = batchOf({ status: "FAILED", bottlesDone: 248 });
    await tick();
    assert.equal(seen.problem, null);
    // The run gave up: that Undo never began.
    assert.equal(seen.batch?.undoFailed, undefined);
  });
});

describe("what only one who watched knows", () => {
  test("R-328: an undo that gave up before it took anything back", async () => {
    server = { ...batchOf(), finishedAt: "2026-12-22T15:13:00Z" };
    await open();
    server = {
      ...batchOf({ status: "FAILED" }),
      finishedAt: "2026-12-22T15:20:00Z",
    };
    await act(() => seen.undo());
    await settle();
    assert.equal(seen.batch?.undoFailed, true);
    await open("batch-1", null);
    server = running();
    await show(<Probe id="none" />);
    await show(<Probe id="batch-1" />);
    server = batchOf({ status: "FAILED" });
    await tick();
    assert.equal(seen.batch?.status, "FAILED");
    assert.equal(seen.batch?.undoFailed, undefined);
  });

  test("R-330: a retry that changes nothing takes itself away", async () => {
    const failed = batchOf({ bottlesDone: 401, bottlesFailed: 1 });
    server = { ...failed, finishedAt: "2026-12-22T15:13:00Z" };
    await open();
    assert.equal(seen.batch?.stuck, undefined);
    // Tried anew, and refused anew: that may still go in.
    server = { ...failed, finishedAt: "2026-12-22T15:14:00Z" };
    await act(() => seen.resume());
    await settle();
    assert.equal(seen.batch?.stuck, undefined);
    await act(() => seen.resume());
    await settle();
    assert.equal(seen.batch?.stuck, true);
  });
});

describe("useLastBatch (R-326)", () => {
  const moved = (over: Partial<Served> = {}) =>
    batchOf({ action: "MOVE", ...over });
  const older = moved({
    id: "older",
    createdAt: new Date(2026, 11, 22, 9, 0).toISOString(),
  });

  test("Undo keeps the line, with what came of it; an older one waits", async () => {
    server = moved();
    last = moved();
    await openLine();
    assert.equal(line.batch?.id, "batch-1");
    const undone = moved({
      status: "UNDONE",
      bottlesDone: 0,
      bottlesUndone: 400,
      bottlesStayed: 2,
    });
    server = undone;
    last = older;
    drawn = [];
    await act(() => line.undo());
    await settle();
    assert.equal(calls().filter((name) => name === "LastBatch").length, 2);
    assert.equal(line.batch?.bottlesStayed, 2);
    // Never blank, and never the older one in its place.
    assert.deepEqual(
      drawn.filter((each) => !each?.startsWith("batch-1 ")),
      [],
    );
  });

  test("Stop and going on don't blink", async () => {
    server = moved({ status: "RUNNING", bottlesDone: 26 });
    last = server;
    await openLine();
    server = moved({ status: "STOPPED", bottlesDone: 30 });
    last = server;
    drawn = [];
    await act(() => line.stop());
    await settle();
    assert.ok(!drawn.includes(null));
    assert.equal(line.batch?.status, "STOPPED");
  });

  test("a newer one takes over; ✕ lasts until then", async () => {
    server = older;
    last = older;
    await openLine();
    await act(async () => line.dismiss());
    await settle();
    assert.equal(line.batch, null);
    server = moved();
    await act(async () => line.follow(answered(moved())));
    await settle();
    assert.equal(line.batch?.id, "batch-1");
  });

  test("another cellar's list starts again", async () => {
    server = moved();
    last = moved();
    await openLine();
    last = null;
    await show(<LineProbe cellarId="lake" />);
    assert.deepEqual([line.batch, line.loading], [null, false]);
  });
});

describe("useStoppedBatch: one put away never hides another (LB47)", () => {
  const stoppedAt = (id: string, hour: number) =>
    batchOf({
      id,
      action: "IMPORT",
      status: "STOPPED",
      createdAt: new Date(2026, 11, 22, hour, 0).toISOString(),
    });
  const first = stoppedAt("first", 9);
  const second = stoppedAt("second", 10);
  const openStopped = async (start: BottleBatch | null = null) => {
    client = makeApiClient({ fetch: transport }).client;
    await show(<StoppedProbe read={{}} start={start} />);
  };
  beforeEach(() => localStorage.clear());
  afterEach(() => {
    localStorage.clear();
    behind = [];
  });

  test("R-545: the older one stays once a later batch is the last", async () => {
    // The second is the last batch, and was put away.
    localStorage.setItem("ca-stopped-batch-away", "second");
    behind = [first];
    await openStopped();
    assert.equal(stopped.batch?.id, "first");
    // Another is the last by now, and both are behind it.
    behind = [second, first];
    await show(<StoppedProbe read={{}} start={answered(second)} />);
    assert.equal(stopped.batch?.id, "first");
    // The next visit, too.
    await act(async () => root.unmount());
    root = createRoot(document.body.appendChild(document.createElement("div")));
    await openStopped(answered(second));
    assert.equal(stopped.batch?.id, "first");
  });

  test("R-545: the newer one's ✕ brings the older in sight, and its own ends it", async () => {
    behind = [second, first];
    await openStopped(answered(second));
    assert.equal(stopped.batch?.id, "second");
    await act(async () => stopped.dismiss());
    await settle();
    assert.equal(stopped.batch?.id, "first");
    await act(async () => stopped.dismiss());
    await settle();
    assert.equal(stopped.batch, null);
  });
});
