/**
 * R-588 (LB53): every way a run ends. For each: what is said, what is kept,
 * whether it can still be reached, and whether the browser asks before the
 * page goes. The real registry, queue, `useFinishRun` and `useLeftRun`.
 */
import { mock } from "bun:test";
import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, test } from "node:test";
import { GlobalRegistrator } from "@happy-dom/global-registrator";

GlobalRegistrator.register({ url: "http://localhost/" });
(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

const pushed: string[] = [];
/** The refresh and the replace, in the order they came. */
const went: string[] = [];
mock.module("@/components/app/useNavigate", () => ({
  useNavigate: () => ({
    push: (href: string) => pushed.push(href),
    replace: (href: string) => {
      pushed.push(`replace ${href}`);
      went.push("replace");
    },
    back() {},
  }),
}));
mock.module("@/hooks/useBackgroundRefresh", () => ({
  // A macrotask after the caller, as the real one.
  useBackgroundRefresh: () => () => void setTimeout(() => went.push("refresh")),
}));
type Toast = {
  words: string;
  description?: string;
  tone?: string;
  actionLabel?: string;
  keepOnAction?: boolean;
  undo?: () => void;
};
/** What is up now, by id, as the Toaster has it. */
const up = new Map<unknown, Toast>();
const said: string[] = [];
let seq = 0;
mock.module("@/components/app/notify", () => ({
  notify: (words: string, options: Toast & { id?: string } = { words: "" }) => {
    seq += 1;
    const id = options.id ?? seq;
    up.set(id, { ...options, words });
    said.push(words);
    return id;
  },
  dismissNotification: (id: unknown) => up.delete(id),
}));

const React = await import("react");
const { act } = React;
const { createRoot } = await import("react-dom/client");
const { useFinishRun } = await import("./useCaptures");
const { useLeftRun } = await import("./left-run");
const { currentCaptures, endCaptures, startCaptures } =
  await import("./registry");
const { forgetKeptDrafts } = await import("@/lib/drafts/use-kept-draft");
type Outcome = import("./captures").CaptureOutcome;
type Queue = import("./captures").CaptureQueue;

let finish: (queue: Queue, isOwnPage?: boolean) => void = () => {};
const Shell = ({ open }: { open: boolean }) => {
  finish = useFinishRun();
  useLeftRun(open, {
    count: 0,
    problem: null,
    retry() {},
    reopen() {},
  });
  return null;
};

let root: ReturnType<typeof createRoot>;
const show = (open: boolean) =>
  act(async () => root.render(<Shell open={open} />));
let online = true;
Object.defineProperty(navigator, "onLine", {
  configurable: true,
  get: () => online,
});
beforeEach(async () => {
  pushed.length = 0;
  said.length = 0;
  out.length = 0;
  up.clear();
  online = true;
  root = createRoot(document.createElement("div"));
  await show(true);
});
afterEach(async () => {
  await act(async () => root.unmount());
  forgetKeptDrafts();
});

const asks = () => {
  const event = new Event("beforeunload", { cancelable: true });
  window.dispatchEvent(event);
  return event.defaultPrevented;
};

/** Reads in flight, by photo. A photo read twice answers its last read. */
type Read = {
  sent: () => void;
  answer: (outcome: Outcome) => Promise<void>;
  breaks: () => Promise<void>;
};
/** The bottles taken back out. */
const out: (string | undefined)[] = [];
const start = (names: string[], cellarId = "c1") => {
  const reads = new Map<string, Read>();
  const queue = startCaptures(
    names.map((name) => new File(["x"], name, { type: "image/jpeg" })),
    cellarId,
    {
      capture: (file, { onSent }) =>
        new Promise((resolve, reject) => {
          const after = (go: () => void) =>
            act(async () => {
              go();
              await new Promise((r) => setTimeout(r));
            });
          reads.set(file.name, {
            sent: () => onSent?.(),
            answer: (outcome) => after(() => resolve(outcome)),
            breaks: () => after(() => reject(new Error("offline"))),
          });
        }),
      undo: async ({ cellarItemId }) => {
        out.push(cellarItemId);
      },
    },
  );
  const read = (name: string): Read => {
    const one = reads.get(name);
    assert.ok(one, `${name} is not going`);
    return one;
  };
  return { queue, read };
};
const SIX = ["1", "2", "3", "4", "5", "6"];
const isNew = (name: string): Outcome => ({
  kind: "new",
  onboardingId: `ob-${name}`,
  itemType: "WINE",
  name,
});
const isAdded = (name: string): Outcome => ({
  kind: "added",
  onboardingId: `ob-${name}`,
  itemType: "WINE",
  name,
  cellarItemId: `ci-${name}`,
});
/** The label allowance, spent: the server keeps the photo it was asked for. */
const spent = (name: string): Outcome => ({
  kind: "stop",
  title: "You've used today's label reads",
  detail:
    "You can try again after 2:03 PM. You can type it, or press Done to keep the photos in To finish.",
  onboardingId: `ob-${name}`,
  kept: true,
});
const noReader = (name: string): Outcome => ({
  kind: "stop",
  title: "The label reader isn't answering",
  detail: "The rest wait here. Try again in a moment.",
  onboardingId: `ob-${name}`,
});
/** Done, as `CaptureRun` presses it: the run ends and the dialog closes. */
const done = async (queue: Queue) => {
  await act(async () => finish(queue));
  await show(false);
};
const toast = () => [...up.values()].at(-1);
const states = (queue: Queue) => queue.snapshot().rows.map((row) => row.status);

describe("Done while photos are still to be sent", () => {
  test("says they are being saved, and kept only once they are", async () => {
    const { queue, read } = start(["1", "2"]);
    read("1").sent();
    await done(queue);
    assert.deepEqual(
      [...up.values()].map(({ words }) => words),
      ["Saving the photos"],
    );
    assert.equal(toast()?.tone, "loading");
    assert.equal(asks(), true);
    await act(async () => read("2").sent());
    assert.equal(asks(), false);
    assert.equal(toast()?.words, "Reading the labels");
    await read("1").answer(isNew("1"));
    await read("2").answer(isNew("2"));
    assert.equal(toast()?.words, "2 kept in To finish");
    assert.equal(toast()?.actionLabel, "View");
    assert.equal(up.size, 1);
    assert.equal(said.length, 3, "said once");
    assert.equal(currentCaptures(), null);
    assert.equal(asks(), false);
  });

  test("one the cellar takes is said added, not kept", async () => {
    const { queue, read } = start(["1", "2"]);
    await done(queue);
    for (const name of ["1", "2"]) read(name).sent();
    await read("1").answer(isAdded("1"));
    assert.equal(toast()?.words, "Reading the labels");
    await read("2").answer(isAdded("2"));
    assert.equal(toast()?.words, "Added 2 bottles");
  });

  test("R-597: all sent, still being read: what became of them once read", async () => {
    const { queue, read } = start(["1", "2"]);
    for (const name of ["1", "2"]) read(name).sent();
    await done(queue);
    assert.deepEqual(said, ["Reading the labels"]);
    assert.equal(asks(), false);
    for (const name of ["1", "2"]) await read(name).answer(isAdded(name));
    assert.deepEqual(said, ["Reading the labels", "Added 2 bottles"]);
    assert.equal(up.size, 1);
  });

  test("all read already: said at once", async () => {
    const { queue, read } = start(["1"]);
    read("1").sent();
    await read("1").answer(isNew("1"));
    await done(queue);
    assert.deepEqual(said, ["1 kept in To finish"]);
  });

  test("R-621: from its own page the refresh goes first, or Next pushes the replace", async () => {
    window.happyDOM?.setURL("http://localhost/cellars/c1/items/add");
    try {
      for (const outcome of [isNew("1"), isAdded("1")]) {
        const { queue, read } = start(["1"]);
        read("1").sent();
        await read("1").answer(outcome);
        went.length = 0;
        await act(async () => {
          finish(queue, true);
          await new Promise((resolve) => setTimeout(resolve, 30));
        });
        assert.deepEqual(went, ["refresh", "replace"]);
      }
    } finally {
      window.happyDOM?.setURL("http://localhost/");
    }
  });

  test("one that couldn't be sent is said, never counted as kept", async () => {
    const { queue, read } = start(["1", "2"]);
    read("1").sent();
    await done(queue);
    await read("2").breaks();
    await read("1").answer(isNew("1"));
    assert.equal(toast()?.words, "1 kept in To finish · 1 photo not sent");
    assert.equal(asks(), false);
  });
});

describe("Done, then the run stops", () => {
  for (const [why, stop, words, detail] of [
    [
      "the allowance",
      spent,
      "3 photos weren’t read · 3 kept in To finish",
      "You've used today's label reads. You can try again after 2:03 PM. You can open Add and press Done to keep the photos in To finish.",
    ],
    [
      "a reader that doesn't answer",
      noReader,
      "6 photos weren’t read",
      "The label reader isn't answering. The rest wait here. Try again in a moment.",
    ],
  ] as const) {
    test(`${why}: what wasn't sent is said, reached, and sent again`, async () => {
      const { queue, read } = start(SIX);
      for (const name of ["1", "2", "3"]) read(name).sent();
      await done(queue);
      assert.equal(currentCaptures(), null);
      for (const name of ["1", "2", "3"]) await read(name).answer(stop(name));
      assert.deepEqual(
        [...up.values()].map((one) => one.words),
        [words],
      );
      assert.equal(toast()?.description, detail);
      assert.equal(toast()?.actionLabel, "Try again");
      assert.equal(
        toast()?.keepOnAction,
        true,
        "the next words are under its id",
      );
      assert.equal(currentCaptures(), queue, "Add shows it");
      assert.equal(asks(), true);

      await act(async () => toast()?.undo?.());
      assert.equal(toast()?.words, "Saving the photos");
      for (const name of SIX) {
        read(name).sent();
        await read(name).answer(isNew(name));
      }
      assert.equal(toast()?.words, "6 kept in To finish");
      assert.equal(asks(), false);
    });
  }

  test("R-600: its numbers add up to the photos chosen, read before Done or not", async () => {
    const names = Array.from({ length: 12 }, (_, i) => `${i + 1}`);
    const { queue, read } = start(names);
    for (const name of ["1", "2", "3"]) {
      read(name).sent();
      await read(name).answer(name === "3" ? isAdded(name) : isNew(name));
    }
    for (const name of ["4", "5", "6"]) read(name).sent();
    await done(queue);
    for (const name of ["4", "5", "6"]) await read(name).answer(spent(name));
    assert.equal(
      toast()?.words,
      "6 photos weren’t read · 5 kept in To finish · 1 added",
    );
    await act(async () => toast()?.undo?.());
    for (const name of names.slice(3)) {
      read(name).sent();
      await read(name).answer(isNew(name));
    }
    assert.equal(toast()?.words, "11 kept in To finish · 1 added");
  });

  test("R-594: two runs into one cellar are each said, and each sent again", async () => {
    const first = start(SIX);
    await done(first.queue);
    await show(true);
    const second = start(["7", "8"]);
    await done(second.queue);
    const words = () => [...up.values()].map((one) => one.words).sort();
    for (const name of ["1", "2", "3"]) {
      await first.read(name).answer(noReader(name));
    }
    assert.deepEqual(words(), ["6 photos weren’t read", "Saving the photos"]);
    for (const name of ["7", "8"]) {
      await second.read(name).answer(noReader(name));
    }
    assert.deepEqual(words(), [
      "2 photos weren’t read",
      "6 photos weren’t read",
    ]);
    await act(async () => {
      for (const one of [...up.values()]) one.undo?.();
    });
    for (const [run, names] of [
      [first, SIX],
      [second, ["7", "8"]],
    ] as const) {
      for (const name of names) {
        run.read(name).sent();
        await run.read(name).answer(isNew(name));
      }
    }
    assert.deepEqual(words(), ["2 kept in To finish", "6 kept in To finish"]);
    assert.equal(asks(), false);
  });

  test("offline: it says so, and goes on by itself once back", async () => {
    const { queue, read } = start(["1"]);
    await done(queue);
    online = false;
    await read("1").breaks();
    assert.equal(toast()?.words, "1 photo wasn’t read");
    assert.equal(
      toast()?.description,
      "You're offline. Photos wait here and send when you're back.",
    );
    assert.equal(asks(), true);
    online = true;
    await act(async () => {
      window.dispatchEvent(new Event("online"));
    });
    assert.equal(toast()?.words, "Saving the photo");
    read("1").sent();
    await read("1").answer(isNew("1"));
    assert.equal(toast()?.words, "Kept in To finish");
    assert.equal(asks(), false);
  });

  test("every photo kept by the server: nothing is lost, and nothing asks", async () => {
    const { queue, read } = start(["1", "2"]);
    for (const name of ["1", "2"]) read(name).sent();
    await done(queue);
    for (const name of ["1", "2"]) await read(name).answer(spent(name));
    assert.deepEqual(said, ["Reading the labels", "2 kept in To finish"]);
    assert.equal(currentCaptures(), null);
    assert.equal(asks(), false);
  });

  test("Add open by then: it says nothing over it, and does once closed", async () => {
    const { queue, read } = start(SIX);
    await done(queue);
    await show(true);
    for (const name of ["1", "2", "3"]) await read(name).answer(spent(name));
    assert.equal(up.size, 0);
    assert.equal(currentCaptures(), queue);
    await show(false);
    assert.match(toast()?.words ?? "", /^3 photos weren’t read/);
  });

  test("another run going by then keeps its place, for the same cellar too", async () => {
    const first = start(SIX);
    await done(first.queue);
    const second = start(["7"]);
    assert.notEqual(second.queue, first.queue);
    for (const name of ["1", "2", "3"])
      await first.read(name).answer(spent(name));
    assert.equal(currentCaptures(), second.queue);
    assert.match(toast()?.words ?? "", /^3 photos weren’t read/);
    endCaptures(second.queue);
    assert.equal(currentCaptures(), first.queue);
  });
});

describe("the other ends", () => {
  test("Done on a stopped run: what can't be kept is said and let go", async () => {
    const { queue, read } = start(["1"]);
    await read("1").answer(noReader("1"));
    assert.equal(asks(), true);
    await done(queue);
    assert.deepEqual(said, ["1 photo not sent"]);
    assert.equal(currentCaptures(), null);
    assert.equal(asks(), false);
    assert.deepEqual(states(queue), []);
  });

  test("closed, not Done: the run stays, and a stop is said", async () => {
    const { queue, read } = start(SIX);
    await show(false);
    assert.deepEqual(said, ["Saving the photos"]);
    for (const name of ["1", "2", "3"]) await read(name).answer(noReader(name));
    assert.deepEqual(
      [...up.values()].map(({ words }) => words),
      ["6 photos weren’t read"],
    );
    assert.equal(currentCaptures(), queue);
    assert.equal(asks(), true);
  });

  test("closed with two going: each one's stop is said", async () => {
    const first = start(["1"], "c1");
    const second = start(["2"], "c2");
    await show(false);
    await first.read("1").answer(noReader("1"));
    assert.ok(
      [...up.values()].some(({ words }) => words === "1 photo wasn’t read"),
    );
    second.read("2").sent();
    await second.read("2").answer(isNew("2"));
    assert.equal(asks(), true);
  });

  for (const isDone of [true, false]) {
    test(`signed out${isDone ? " after Done" : ""}: nothing is left to ask about, or to show whoever is next`, async () => {
      const { queue, read } = start(SIX);
      if (isDone) await done(queue);
      else await show(false);
      await act(async () => forgetKeptDrafts());
      assert.equal(asks(), false);
      assert.equal(currentCaptures(), null);
      assert.equal(up.size, 0);
      const before = said.length;
      for (const name of ["1", "2", "3"])
        await read(name).answer(noReader(name));
      assert.equal(said.length, before);
      assert.equal(asks(), false);
      assert.equal(currentCaptures(), null);
      assert.throws(() => read("4"), /not going/);
    });
  }
});

describe("R-619: a run left with X, and added to later", () => {
  type Run = ReturnType<typeof start>;
  const settle = async (
    { read }: Run,
    names: string[],
    as: (name: string) => Outcome,
  ) => {
    for (const name of names) {
      read(name).sent();
      await read(name).answer(as(name));
    }
  };
  const FIVE = SIX.slice(0, 5);
  /** Five photos read with Add open, which is closed with X and opened again. */
  const sitting = async (as: (name: string) => Outcome) => {
    const first = start(FIVE);
    await settle(first, FIVE, as);
    await show(false);
    assert.deepEqual(said, []);
    await show(true);
    return first;
  };
  /** More photos for the same cellar: the same run. */
  const more = (run: Run, names: string[]) => {
    // The run keeps the reader it was made with.
    act(() =>
      run.queue.add(
        names.map((name) => new File(["x"], name, { type: "image/jpeg" })),
      ),
    );
  };
  const undoToast = () =>
    act(async () => {
      toast()?.undo?.();
      await new Promise((r) => setTimeout(r));
    });

  test("closed: only this sitting's bottle is said, and taken out", async () => {
    const run = await sitting(isAdded);
    more(run, ["late"]);
    await show(false);
    await settle(run, ["late"], isAdded);
    assert.equal(toast()?.words, "Added late");
    await undoToast();
    assert.deepEqual(out, ["ci-late"]);
  });

  test("closed: earlier drafts aren't said to be kept again", async () => {
    const run = await sitting(isNew);
    more(run, ["6", "7"]);
    await show(false);
    await settle(run, ["6"], isNew);
    await settle(run, ["7"], isAdded);
    assert.equal(toast()?.words, "1 kept in To finish · 1 added");
  });

  test("Done: the same, and its Undo leaves the earlier five in", async () => {
    const run = await sitting(isAdded);
    more(run, ["6", "7"]);
    await settle(run, ["6", "7"], isAdded);
    await done(run.queue);
    assert.equal(toast()?.words, "Added 2 bottles");
    await undoToast();
    assert.deepEqual(out, ["ci-6", "ci-7"]);
  });

  test("Done while it is read: the same", async () => {
    const run = await sitting(isAdded);
    more(run, ["late"]);
    await done(run.queue);
    await settle(run, ["late"], isAdded);
    assert.equal(toast()?.words, "Added late");
    await undoToast();
    assert.deepEqual(out, ["ci-late"]);
  });

  test("Done with nothing new says nothing of what is on the shelf", async () => {
    const run = await sitting(isAdded);
    await done(run.queue);
    assert.deepEqual(said, []);
    assert.equal(currentCaptures(), null);
  });

  test("a stop: the numbers are this sitting's photos", async () => {
    const run = await sitting(isAdded);
    const names = ["6", "7", "8", "9", "10"];
    more(run, names);
    await settle(run, ["6"], isAdded);
    await show(false);
    for (const name of ["7", "8", "9"]) {
      run.read(name).sent();
      await run.read(name).answer(spent(name));
    }
    assert.equal(
      toast()?.words,
      "1 photo wasn’t read · 3 kept in To finish · 1 added",
    );
    await act(async () => toast()?.undo?.());
    await settle(run, names.slice(1), isAdded);
    assert.equal(toast()?.words, "Added 5 bottles");
    await undoToast();
    assert.deepEqual(
      out,
      names.map((name) => `ci-${name}`),
    );
  });

  test("a stop left for a later sitting is still open in it", async () => {
    const run = start(["1", "2"]);
    await settle(run, ["1"], isAdded);
    await run.read("2").answer(noReader("2"));
    await show(false);
    assert.equal(toast()?.words, "1 photo wasn’t read · Added 1");
    await show(true);
    await show(false);
    assert.equal(toast()?.words, "1 photo wasn’t read");
    await act(async () => toast()?.undo?.());
    await settle(run, ["2"], isAdded);
    assert.equal(toast()?.words, "Added 2");
  });

  test("Undo pressed in Add first: neither counted nor taken out again", async () => {
    const run = await sitting(isAdded);
    more(run, ["6", "7", "8"]);
    await settle(run, ["6"], isAdded);
    const [one, , , , , six] = run.queue.snapshot().rows;
    await act(async () => run.queue.undo(one?.id ?? ""));
    await act(async () => run.queue.undo(six?.id ?? ""));
    assert.deepEqual(out, ["ci-1", "ci-6"]);
    await show(false);
    await settle(run, ["7", "8"], isAdded);
    assert.equal(toast()?.words, "Added 2 bottles");
    await undoToast();
    assert.deepEqual(out, ["ci-1", "ci-6", "ci-7", "ci-8"]);
  });

  test("an earlier photo sent again is this sitting's", async () => {
    const run = start(["1"]);
    await run.read("1").answer({ kind: "failed", reason: "blurry" });
    await show(false);
    await show(true);
    const [row] = run.queue.snapshot().rows;
    act(() =>
      run.queue.replace(
        row?.id ?? "",
        new File(["x"], "again", { type: "image/jpeg" }),
      ),
    );
    await show(false);
    await settle(run, ["again"], isAdded);
    assert.equal(toast()?.words, "Added again");
  });
});
