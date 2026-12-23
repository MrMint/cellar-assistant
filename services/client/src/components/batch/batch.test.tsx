/** The batch line, the bar and the panel, state by state. */
import { mock } from "bun:test";
import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, test } from "node:test";
import { GlobalRegistrator } from "@happy-dom/global-registrator";

GlobalRegistrator.register({ url: "http://localhost/" });
(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;
mock.module("next/navigation", () => ({
  useRouter: () => ({ push: () => {}, replace: () => {}, prefetch: () => {} }),
  usePathname: () => "/",
  useSearchParams: () => new URLSearchParams(),
}));

const { act } = await import("react");
const { createRoot } = await import("react-dom/client");

const { BatchLine } = await import("./BatchLine");
const { BatchPanel, BatchPhotos } = await import("./BatchPanel");
const { BatchProgress } = await import("./BatchProgress");
const { BATCH_POLL_MS, useBatchPolling } = await import("./useBatchPolling");
const { batchOf, HOME, LAKE, NOW } = await import("./fixture");
type BatchStatus = import("./batch-words").BatchStatus;

let box: HTMLElement;
let root: ReturnType<typeof createRoot>;
const render = (node: import("react").ReactNode) =>
  act(async () => root.render(node));
const press = (el: Element | null | undefined) =>
  act(async () => (el as HTMLElement).click());
const button = (name: string) =>
  [...document.querySelectorAll("button")].find(
    (el) => (el.getAttribute("aria-label") ?? el.textContent) === name,
  );

beforeEach(() => {
  box = document.body.appendChild(document.createElement("div"));
  root = createRoot(box);
});
afterEach(async () => {
  await act(async () => root.unmount());
  document.body.innerHTML = "";
});

const noop = () => {};

describe("BatchLine", () => {
  test("a finished batch: its words, Undo named in full, and ✕", async () => {
    const pressed: string[] = [];
    await render(
      <BatchLine
        batch={batchOf()}
        cellarId={HOME.id}
        now={NOW}
        onUndo={() => pressed.push("undo")}
        onDismiss={() => pressed.push("close")}
      />,
    );
    assert.match(box.textContent ?? "", /402 bottles added31 in Lake House/);
    await press(button("Undo, take the 402 back out"));
    await press(button("Close"));
    assert.deepEqual(pressed, ["undo", "close"]);
  });

  test("the server says no time of day: its zone isn't the person's", async () => {
    const { renderToString } = await import("react-dom/server");
    const html = renderToString(<BatchLine batch={batchOf()} now={NOW} />);
    assert.match(html, /402 bottles added/);
    assert.doesNotMatch(html, /3:12/);
    await render(<BatchLine batch={batchOf()} now={NOW} />);
    assert.match(box.textContent ?? "", /3:12/);
  });

  test("the day is up: no Undo", async () => {
    await render(
      <BatchLine
        batch={batchOf({ undoableUntil: NOW.toISOString() })}
        now={NOW}
        onUndo={noop}
      />,
    );
    assert.equal(box.querySelectorAll("button").length, 0);
  });

  test("S12: running, a page's line has the count and Stop; the bar's waits", async () => {
    const batch = batchOf({
      action: "MOVE",
      status: "RUNNING",
      bottlesTotal: 57,
      bottlesDone: 26,
    });
    await render(<BatchLine batch={batch} onStop={noop} onDismiss={noop} />);
    assert.ok(button("Stop"));
    assert.equal(button("Close"), undefined);
    const bar = box.querySelector('[role="progressbar"]');
    assert.equal(bar?.getAttribute("aria-label"), "Moving 26 of 57");
    assert.equal(bar?.getAttribute("aria-valuenow"), "46");
    await render(<BatchLine batch={batch} look="bar" onStop={noop} />);
    assert.equal(box.innerHTML, "");
  });

  test("undone: See them only when some stayed", async () => {
    const undone = {
      status: "UNDONE",
      bottlesDone: 0,
      bottlesUndone: 398,
      undoableUntil: null,
    } as const;
    await render(
      <BatchLine
        batch={batchOf({ ...undone, bottlesStayed: 4 })}
        onUndo={noop}
        onSee={noop}
      />,
    );
    assert.ok(button("See them"));
    assert.equal(box.querySelectorAll("button").length, 1);
    await render(<BatchLine batch={batchOf(undone)} onSee={noop} />);
    assert.equal(button("See them"), undefined);
  });

  test("a pressed Undo spins and takes no second press", async () => {
    await render(
      <BatchLine batch={batchOf()} now={NOW} onUndo={noop} busy="undo" />,
    );
    const undo = button("Undo, take the 402 back out");
    assert.equal(undo?.disabled, true);
    assert.equal(undo?.getAttribute("aria-busy"), "true");
  });
});

describe("BatchProgress", () => {
  test("what didn't move, with Try again; nothing once all is in", async () => {
    const failed = batchOf({
      action: "MOVE",
      bottlesTotal: 57,
      bottlesDone: 54,
      bottlesFailed: 3,
    });
    await render(<BatchProgress batch={failed} short onResume={noop} />);
    assert.equal(box.textContent, "3 didn’t moveTry again");
    await render(<BatchProgress batch={batchOf()} short onResume={noop} />);
    assert.equal(box.innerHTML, "");
    await render(
      <BatchProgress
        batch={{ ...failed, stuck: true }}
        short
        onResume={noop}
      />,
    );
    assert.equal(box.textContent, "3 didn’t move, no longer there");
  });

  test("R-329: on the bar, a move with nothing to do says so", async () => {
    const batch = batchOf({
      action: "MOVE",
      bottlesTotal: 12,
      bottlesDone: 0,
      bottlesSkipped: 12,
      cellars: [],
    });
    await render(<BatchLine batch={batch} look="bar" now={NOW} />);
    assert.equal(box.textContent, "12 already there");
  });

  test("R-328: an undo that gave up has one way on, in each look", async () => {
    const batch = batchOf({
      status: "FAILED",
      bottlesDone: 100,
      bottlesUndone: 302,
    });
    const names = () =>
      [...box.querySelectorAll("button")].map((el) => el.textContent);
    await render(
      <BatchPanel batch={batch} now={NOW} onUndo={noop} onResume={noop} />,
    );
    assert.match(box.textContent ?? "", /The undo stopped part way\./);
    assert.deepEqual(names(), ["Undo the other 100"]);
    await render(<BatchPanel batch={batch} now={NOW} onUndo={noop} />);
    assert.deepEqual(names(), ["Undo"]);
    await render(<BatchLine batch={batch} now={NOW} onUndo={noop} />);
    assert.deepEqual(names(), ["Undo"]);
    await render(
      <BatchLine batch={batch} look="bar" now={NOW} onUndo={noop} />,
    );
    assert.deepEqual(names(), []);
    await render(<BatchProgress batch={batch} short onResume={noop} />);
    assert.deepEqual(names(), ["Undo the other 100"]);
  });
});

describe("BatchPanel", () => {
  const names = () =>
    [...box.querySelectorAll("button")].map(
      (el) => el.getAttribute("aria-label") ?? el.textContent,
    );
  const panel = (batch: ReturnType<typeof batchOf>, extra = {}) =>
    render(
      <BatchPanel
        batch={batch}
        now={NOW}
        onStop={noop}
        onUndo={noop}
        onResume={noop}
        cellarHref={(id) => `/cellars/${id}/items`}
        {...extra}
      />,
    );
  const live = () =>
    box.querySelector('[role="status"]')?.getAttribute("aria-live");

  test("running: Stop alone, and the count is not read out", async () => {
    await panel(batchOf({ status: "RUNNING", bottlesDone: 226 }));
    assert.deepEqual(names(), ["Stop"]);
    assert.equal(live(), "off");
  });

  test("stopped and part-failed: Undo and the way on", async () => {
    await panel(batchOf({ status: "STOPPED", bottlesDone: 248 }));
    assert.deepEqual(names(), [
      "Undo, take the 248 back out",
      "Add the other 154",
    ]);
    await panel(batchOf({ bottlesDone: 347, bottlesFailed: 55 }));
    assert.match(box.textContent ?? "", /55 didn’t go in\./);
    assert.deepEqual(names(), ["Undo, take the 347 back out", "Try again"]);
    assert.equal(live(), "polite");
  });

  test("done: each cellar opens, a deleted one doesn't", async () => {
    await panel(
      batchOf({
        cellars: [
          { cellar: HOME, bottles: 370 },
          { cellar: LAKE, bottles: 31 },
          { cellar: null, bottles: 1 },
        ],
      }),
      { action: <button type="button">Done</button> },
    );
    assert.deepEqual(
      [...box.querySelectorAll("a")].map((el) => el.getAttribute("href")),
      ["/cellars/home/items", "/cellars/lake/items"],
    );
    assert.match(box.textContent ?? "", /A deleted cellar1 bottle/);
    assert.deepEqual(names(), ["Undo, take the 402 back out", "Done"]);
  });

  test("a press that failed is said in place", async () => {
    await panel(batchOf(), { problem: "Couldn’t undo. Try again." });
    assert.match(box.textContent ?? "", /Couldn’t undo\. Try again\./);
  });

  test("undone has no panel; photos end in how many more", async () => {
    await panel(batchOf({ status: "UNDONE" }));
    assert.equal(box.innerHTML, "");
    await render(
      <BatchPhotos more={166}>
        <span />
      </BatchPhotos>,
    );
    assert.equal(box.textContent, "+166");
  });
});

describe("useBatchPolling (LB17)", () => {
  let asked = 0;
  let settled = 0;
  function Probe({ status }: { status: BatchStatus | undefined }) {
    useBatchPolling(status, {
      ask: () => {
        asked += 1;
      },
      onSettled: () => {
        settled += 1;
      },
    });
    return null;
  }
  const hide = (hidden: boolean) =>
    act(async () => {
      Object.defineProperty(document, "hidden", {
        configurable: true,
        value: hidden,
      });
      document.dispatchEvent(new Event("visibilitychange"));
    });
  const real = { set: globalThis.setInterval, clear: globalThis.clearInterval };
  /** The running timers, by hand. */
  const timers = new Map<number, () => void>();
  const tick = () =>
    act(async () => {
      for (const run of [...timers.values()]) run();
    });

  beforeEach(() => {
    asked = 0;
    settled = 0;
    timers.clear();
    let next = 0;
    globalThis.setInterval = ((run: () => void, ms: number) => {
      assert.equal(ms, BATCH_POLL_MS);
      next += 1;
      timers.set(next, run);
      return next;
    }) as unknown as typeof setInterval;
    globalThis.clearInterval = ((id: number) => {
      timers.delete(id);
    }) as unknown as typeof clearInterval;
  });
  afterEach(() => {
    globalThis.setInterval = real.set;
    globalThis.clearInterval = real.clear;
    Reflect.deleteProperty(document, "hidden");
  });

  test("asks while it runs, not while hidden, once on return", async () => {
    await render(<Probe status="RUNNING" />);
    assert.equal(asked, 0);
    await tick();
    assert.equal(asked, 1);
    await hide(true);
    assert.equal(timers.size, 0);
    await hide(false);
    assert.equal(asked, 2);
    assert.equal(timers.size, 1);
  });

  test("stops when it settles and says so once", async () => {
    await render(<Probe status="RUNNING" />);
    await render(<Probe status={undefined} />);
    assert.equal(settled, 0, "a read that is away is not an end");
    await render(<Probe status="COMPLETED" />);
    await render(<Probe status="COMPLETED" />);
    assert.equal(settled, 1);
    assert.equal(timers.size, 0);
  });

  test("already over when it is opened: neither", async () => {
    await render(<Probe status="COMPLETED" />);
    await hide(false);
    assert.deepEqual([asked, settled, timers.size], [0, 0, 0]);
  });
});
