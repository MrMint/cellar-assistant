import { afterEach, describe, expect, test } from "bun:test";
import { SomeStayed } from "@/components/common/OnboardingWizard/undo-file";
import {
  type CaptureDeps,
  type CaptureOutcome,
  createCaptureQueue,
  MAX_BATCH,
  MAX_IN_FLIGHT,
  runCountLine,
} from "./captures";

const photo = (name: string, type = "image/jpeg") =>
  new File(["x"], name, { type });

/** A `capture` whose reads the test settles by hand, in any order. */
const manual = () => {
  const started: { name: string; cellarId: string; replaces?: string }[] = [];
  const pending = new Map<string, (outcome: CaptureOutcome) => void>();
  const undos: { cellarId: string; cellarItemId: string }[] = [];
  let n = 0;
  const deps: CaptureDeps = {
    capture: (file, { cellarId, replaces }) => {
      started.push({
        name: file.name,
        cellarId,
        ...(replaces === undefined ? {} : { replaces }),
      });
      return new Promise((resolve) => pending.set(file.name, resolve));
    },
    undo: async (bottle) => {
      undos.push(bottle);
    },
    mintId: () => `row-${++n}`,
  };
  const answer = async (name: string, outcome: CaptureOutcome) => {
    const resolve = pending.get(name);
    if (resolve === undefined) throw new Error(`${name} is not reading`);
    pending.delete(name);
    resolve(outcome);
    await Promise.resolve();
    await Promise.resolve();
  };
  return { deps, started, undos, answer };
};

const added = (name: string): CaptureOutcome => ({
  kind: "added",
  onboardingId: `ob-${name}`,
  itemId: `item-${name}`,
  itemType: "WINE",
  name,
  cellarItemId: `ci-${name}`,
});

describe("createCaptureQueue", () => {
  test("reads at most three at once, then the next as one settles", async () => {
    const { deps, started, answer } = manual();
    const queue = createCaptureQueue("cellar-1", deps);
    queue.add(["a", "b", "c", "d", "e"].map((name) => photo(name)));
    expect(MAX_IN_FLIGHT).toBe(3);
    expect(started.map((one) => one.name)).toEqual(["a", "b", "c"]);
    expect(queue.snapshot().rows.map((row) => row.status)).toEqual([
      "reading",
      "reading",
      "reading",
      "waiting",
      "waiting",
    ]);
    await answer("b", added("b"));
    expect(started.map((one) => one.name)).toEqual(["a", "b", "c", "d"]);
    expect(runCountLine(queue.snapshot().rows)).toBe(
      "5 photos · 3 reading · 1 waiting · 1 added",
    );
  });

  test("every read goes into the batch's own cellar", async () => {
    const { deps, started } = manual();
    const queue = createCaptureQueue("cellar-1", deps);
    queue.add([photo("a"), photo("b")]);
    expect(started.every((one) => one.cellarId === "cellar-1")).toBe(true);
  });

  test("takes fifty photos a batch, and only images", () => {
    const { deps } = manual();
    const queue = createCaptureQueue("cellar-1", deps);
    const many = Array.from({ length: MAX_BATCH + 4 }, (_, i) =>
      photo(`p${i}`),
    );
    queue.add([photo("list.csv", "text/csv"), ...many]);
    expect(queue.snapshot().rows).toHaveLength(MAX_BATCH);
    expect(queue.snapshot().leftOut).toBe(4);
    expect(
      queue.snapshot().rows.some((row) => row.fileName === "list.csv"),
    ).toBe(false);
  });

  test("a quota stop keeps what is queued, and resume sends it", async () => {
    const { deps, started, answer } = manual();
    const queue = createCaptureQueue("cellar-1", deps);
    queue.add(["a", "b", "c", "d", "e"].map((name) => photo(name)));
    await answer("a", {
      kind: "stop",
      title: "You've used today's reads",
      detail: "More tomorrow.",
    });
    // Nothing new starts while stopped; `a` waits again, behind nothing.
    expect(started.map((one) => one.name)).toEqual(["a", "b", "c"]);
    expect(queue.snapshot().stopped?.title).toBe("You've used today's reads");
    await answer("b", added("b"));
    expect(started).toHaveLength(3);
    const waiting = queue
      .snapshot()
      .rows.filter((row) => row.status === "waiting")
      .map((row) => row.fileName);
    expect(waiting).toEqual(["a", "d", "e"]);

    queue.resume();
    expect(queue.snapshot().stopped).toBeNull();
    expect(started.map((one) => one.name)).toEqual(["a", "b", "c", "a", "d"]);
  });

  test("a read that throws fails its row, and the queue goes on", async () => {
    let calls = 0;
    const queue = createCaptureQueue("cellar-1", {
      capture: async () => {
        calls += 1;
        throw new Error("network");
      },
      undo: async () => {},
    });
    queue.add([photo("a"), photo("b")]);
    await queue.idle();
    expect(calls).toBe(2);
    expect(queue.snapshot().rows.map((row) => row.status)).toEqual([
      "failed",
      "failed",
    ]);
  });

  test("Undo takes the bottle out of the batch's cellar, once", async () => {
    const { deps, undos, answer } = manual();
    const queue = createCaptureQueue("cellar-1", deps);
    queue.add([photo("a"), photo("b")]);
    await answer("a", added("a"));
    const [rowA, rowB] = queue.snapshot().rows;
    // A row with no bottle filed has nothing to take back.
    await queue.undo(rowB?.id ?? "");
    expect(undos).toEqual([]);
    await queue.undo(rowA?.id ?? "");
    await queue.undo(rowA?.id ?? "");
    expect(undos).toEqual([{ cellarId: "cellar-1", cellarItemId: "ci-a" }]);
    expect(queue.snapshot().rows[0]?.status).toBe("undone");
  });

  test("Undo of an Add new names the draft it finished", async () => {
    const { deps, undos, answer } = manual();
    const queue = createCaptureQueue("cellar-1", deps);
    queue.add([photo("a")]);
    await answer("a", { kind: "new", onboardingId: "ob-a" });
    const id = queue.snapshot().rows[0]?.id ?? "";
    queue.settle(id, {
      status: "added",
      cellarItemId: "ci-a",
      draftDone: true,
    });
    await queue.undo(id);
    expect(undos).toEqual([
      { cellarId: "cellar-1", cellarItemId: "ci-a", draftId: "ob-a" },
    ]);
  });

  const batchRow = async (fail?: Error) => {
    const { deps, answer } = manual();
    const asked: unknown[] = [];
    const queue = createCaptureQueue("cellar-1", {
      ...deps,
      undo: async (bottle) => {
        asked.push(bottle);
        if (fail !== undefined) throw fail;
      },
    });
    queue.add([photo("a")]);
    await answer("a", { kind: "which", onboardingId: "ob-a" });
    const id = queue.snapshot().rows[0]?.id ?? "";
    // Its bottles are in, though which they are couldn't be read.
    queue.settle(id, { status: "added", batchId: "batch-1", draftDone: true });
    return { queue, id, asked };
  };

  test("a batch whose bottles' ids got lost is undone by the batch", async () => {
    const { queue, id, asked } = await batchRow();
    await queue.undo(id);
    expect(asked).toEqual([
      { cellarId: "cellar-1", batchId: "batch-1", draftId: "ob-a" },
    ]);
    expect(queue.snapshot().rows[0]?.status).toBe("undone");
  });

  test("an Undo that left some in: the row stays added, and isn't asked again", async () => {
    const { queue, id, asked } = await batchRow(new SomeStayed("1 stayed."));
    await expect(queue.undo(id)).rejects.toThrow("1 stayed.");
    expect(queue.snapshot().rows[0]).toMatchObject({
      status: "added",
      busy: false,
    });
    await queue.undo(id);
    expect(asked).toHaveLength(1);
  });

  test("two quick Undo taps take one bottle out", async () => {
    const { deps, undos, answer } = manual();
    const queue = createCaptureQueue("cellar-1", deps);
    queue.add([photo("a")]);
    await answer("a", added("a"));
    const id = queue.snapshot().rows[0]?.id ?? "";
    await Promise.all([queue.undo(id), queue.undo(id)]);
    expect(undos).toHaveLength(1);
  });

  test("Replace photo reads a new file only in a failed row", async () => {
    const { deps, started, answer } = manual();
    const queue = createCaptureQueue("cellar-1", deps);
    queue.add([photo("a"), photo("b")]);
    await answer("a", { kind: "failed", reason: "Too blurry to read" });
    await answer("b", added("b"));
    const [rowA, rowB] = queue.snapshot().rows;
    queue.replace(rowB?.id ?? "", photo("b2"));
    expect(started.map((one) => one.name)).toEqual(["a", "b"]);
    queue.replace(rowA?.id ?? "", photo("a2"));
    expect(started.map((one) => one.name)).toEqual(["a", "b", "a2"]);
    expect(queue.snapshot().rows[0]).toMatchObject({
      status: "reading",
      fileName: "a2",
    });
  });
});

describe("runCountLine", () => {
  test("the board's count", () => {
    const rows = [
      "which",
      "failed",
      "reading",
      "reading",
      "added",
      "added",
    ].map((status, i) => ({
      id: `r${i}`,
      status: status as "which",
      fileName: `${i}.jpg`,
    }));
    expect(runCountLine(rows)).toBe(
      "6 photos · 2 to finish · 2 reading · 2 added",
    );
  });
});

describe("a row's earlier session goes when it is read again (F-17, F-18)", () => {
  test("Replace photo on a failed row passes its session as replaces", async () => {
    const { deps, started, answer } = manual();
    const queue = createCaptureQueue("cellar-1", deps);
    queue.add([photo("a")]);
    await answer("a", {
      kind: "failed",
      onboardingId: "ob-a",
      reason: "Too blurry to read",
    });
    queue.replace(queue.snapshot().rows[0]?.id ?? "", photo("a2"));
    expect(started.at(-1)).toEqual({
      name: "a2",
      cellarId: "cellar-1",
      replaces: "ob-a",
    });
    await answer("a2", added("a2"));
    // Read once: the replaced session is not passed again.
    expect(queue.snapshot().rows[0]?.replaces).toBeUndefined();
  });

  test("resume after a stop passes the started session as replaces", async () => {
    const { deps, started, answer } = manual();
    const queue = createCaptureQueue("cellar-1", deps);
    queue.add([photo("a")]);
    await answer("a", {
      kind: "stop",
      onboardingId: "ob-a-1",
      title: "The label reader isn't answering",
      detail: "Try again in a moment.",
    });
    queue.resume();
    expect(started).toEqual([
      { name: "a", cellarId: "cellar-1" },
      { name: "a", cellarId: "cellar-1", replaces: "ob-a-1" },
    ]);
  });
});

describe("CAPTURE-4: offline", () => {
  const network = globalThis as unknown as {
    navigator: { onLine?: boolean };
    window?: EventTarget;
  };
  const before = { navigator: network.navigator, window: network.window };
  afterEach(() => {
    for (const key of ["navigator", "window"] as const)
      Object.defineProperty(globalThis, key, {
        configurable: true,
        writable: true,
        value: before[key],
      });
  });

  test("a photo added offline waits, and sends once the connection is back", async () => {
    const page = new EventTarget();
    const nav = { onLine: false };
    Object.defineProperty(globalThis, "navigator", {
      configurable: true,
      value: nav,
    });
    Object.defineProperty(globalThis, "window", {
      configurable: true,
      value: page,
    });
    const cellars: string[] = [];
    const queue = createCaptureQueue("cellar-1", {
      capture: async (file, { cellarId }) => {
        if (!nav.onLine) throw new TypeError("Failed to fetch");
        cellars.push(cellarId);
        return added(file.name);
      },
      undo: async () => {},
    });
    queue.add(["a", "b", "c", "d"].map((name) => photo(name)));
    await queue.idle();
    expect(runCountLine(queue.snapshot().rows)).toBe("4 photos · 4 waiting");
    expect(queue.snapshot().stopped?.title).toBe("You're offline");

    nav.onLine = true;
    page.dispatchEvent(new Event("online"));
    await queue.idle();
    expect(queue.snapshot().stopped).toBeNull();
    expect(runCountLine(queue.snapshot().rows)).toBe("4 photos · 4 added");
    expect(cellars).toEqual(Array(4).fill("cellar-1"));
  });
});

describe("CAPTURE-11: Done on a stopped run", () => {
  const stop = (file: File, kept: boolean): CaptureOutcome => ({
    kind: "stop",
    title: "You've reached your limit for now",
    detail: "Try again later.",
    onboardingId: `ob-${file.name}`,
    kept,
  });

  test("keep sends each photo held only here, once; a resend replaces its draft", async () => {
    const sent: string[] = [];
    let limited = true;
    const queue = createCaptureQueue("cellar-1", {
      capture: async (file, { replaces }) => {
        sent.push(
          `${file.name}${replaces === undefined ? "" : `<${replaces}`}`,
        );
        return limited ? stop(file, true) : added(file.name);
      },
      undo: async () => {},
    });
    queue.add(["a", "b", "c", "d", "e", "f"].map((name) => photo(name)));
    await queue.idle();
    expect(sent).toEqual(["a", "b", "c"]);
    expect(await queue.keep()).toBe(0);
    expect(sent.toSorted()).toEqual(["a", "b", "c", "d", "e", "f"]);
    expect(queue.snapshot().rows.every((row) => row.kept === true)).toBe(true);

    limited = false;
    sent.length = 0;
    queue.resume();
    await queue.idle();
    expect(sent).toContain("a<ob-a");
    expect(sent).toHaveLength(6);
  });

  test("keep says how many it couldn't send; dropped, they never are", async () => {
    let calls = 0;
    const queue = createCaptureQueue("cellar-1", {
      capture: async (file) => {
        calls += 1;
        return stop(file, false);
      },
      undo: async () => {},
    });
    queue.add([photo("a"), photo("b")]);
    await queue.idle();
    expect(await queue.keep()).toBe(2);
    queue.drop();
    calls = 0;
    queue.resume();
    expect(calls).toBe(0);
    expect(queue.snapshot().rows).toEqual([]);
  });
});

describe("one photo is sent once, and a run left is over", () => {
  const stopped: CaptureOutcome = {
    kind: "stop",
    title: "The label reader isn't answering",
    detail: "Try again in a moment.",
  };

  test("R-3: Try again while Done keeps the photos sends each one once", async () => {
    const sent: string[] = [];
    let back = false;
    const queue = createCaptureQueue("cellar-1", {
      capture: async (file) => {
        if (!back) return stopped;
        sent.push(file.name);
        await new Promise((resolve) => setTimeout(resolve, 5));
        return added(file.name);
      },
      undo: async () => {},
    });
    const names = ["a", "b", "c", "d", "e", "f", "g", "h"];
    queue.add(names.map((name) => photo(name)));
    await queue.idle();
    back = true;
    const keeping = queue.keep();
    await new Promise((resolve) => setTimeout(resolve, 2));
    queue.resume();
    expect(await keeping).toBe(0);
    expect(sent.toSorted()).toEqual(names);
    expect(runCountLine(queue.snapshot().rows)).toBe("8 photos · 8 added");
  });

  test("R-5: dropped, photos kept in To finish aren't sent again back online", async () => {
    const page = new EventTarget();
    const nav = { onLine: true };
    const before = {
      navigator: globalThis.navigator,
      window: globalThis.window,
    };
    const set = (key: string, value: unknown) =>
      Object.defineProperty(globalThis, key, {
        configurable: true,
        writable: true,
        value,
      });
    set("navigator", nav);
    set("window", page);
    try {
      let calls = 0;
      const queue = createCaptureQueue("cellar-1", {
        capture: async () => {
          calls += 1;
          if (!nav.onLine) throw new TypeError("Failed to fetch");
          return { ...stopped, onboardingId: `ob-${calls}`, kept: true };
        },
        undo: async () => {},
      });
      queue.add(["a", "b", "c", "d"].map((name) => photo(name)));
      await queue.idle();
      nav.onLine = false;
      expect(await queue.keep()).toBe(1);
      queue.drop();
      calls = 0;
      nav.onLine = true;
      page.dispatchEvent(new Event("online"));
      queue.resume();
      await queue.idle();
      expect(calls).toBe(0);
      expect(queue.snapshot().rows).toEqual([]);
    } finally {
      set("navigator", before.navigator);
      set("window", before.window);
    }
  });
});

describe("F-242: the doc comment names Home's live drop", () => {
  test("it points at HomeDrop, not the deleted HomeDropZone", async () => {
    const source = await Bun.file(
      new URL("./captures.ts", import.meta.url).pathname,
    ).text();
    expect(source).not.toContain("HomeDropZone");
    expect(source).toContain("(`HomeDrop`)");
  });
});
