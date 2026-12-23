import { afterEach, beforeEach, expect, mock, spyOn, test } from "bun:test";
import * as toaster from "@/components/app/notify";
import { type CaptureOutcome, createCaptureQueue } from "./captures";
import { watchLeftRun } from "./left-run";

/** R-512: Add left while a run was going says what the phone's does. */
let said: { words: string; options: toaster.NotifyOptions }[] = [];
let gone: unknown[] = [];
beforeEach(() => {
  said = [];
  gone = [];
  (globalThis as { window?: unknown }).window ??= new EventTarget();
  spyOn(toaster, "notify").mockImplementation((words, options = {}) => {
    said.push({ words: String(words), options });
    return "";
  });
  spyOn(toaster, "dismissNotification").mockImplementation((id) => {
    gone.push(id);
  });
});
afterEach(() => mock.restore());

const left = (names: string[]) => {
  const reads = new Map<
    string,
    { sent: () => void; answer: (outcome: CaptureOutcome) => void }
  >();
  const queue = createCaptureQueue("home", {
    capture: (file, { onSent }) =>
      new Promise((answer) =>
        reads.set(file.name, { sent: () => onSent?.(), answer }),
      ),
    undo: async () => {},
  });
  queue.add(names.map((name) => new File(["x"], name, { type: "image/jpeg" })));
  const opened: string[] = [];
  const stop = watchLeftRun(queue, {
    openToFinish: () => opened.push("to finish"),
    refresh: () => {},
  });
  const read = (name: string) => {
    const one = reads.get(name);
    if (one === undefined) throw new Error(`${name} is not going`);
    return one;
  };
  return {
    queue,
    stop,
    opened,
    sent: (name: string) => read(name).sent(),
    answer: async (name: string, outcome: CaptureOutcome) => {
      read(name).answer(outcome);
      await new Promise((resolve) => setTimeout(resolve));
    },
  };
};
const words = () => said.map((one) => one.words);
const isNew: CaptureOutcome = {
  kind: "new",
  onboardingId: "ob",
  itemType: "WINE",
  name: "a",
} as CaptureOutcome;

test("one photo: saving, reading, kept, in one toast", async () => {
  const run = left(["a"]);
  expect(words()).toEqual(["Saving the photo"]);
  run.sent("a");
  await run.answer("a", isNew);
  expect(words()).toEqual([
    "Saving the photo",
    "Reading the label",
    "Kept in To finish",
  ]);
  expect(new Set(said.map(({ options }) => options.id)).size).toBe(1);
  expect(said.map(({ options }) => options.tone)).toEqual([
    "loading",
    "loading",
    undefined,
  ]);
  said[2]?.options.undo?.();
  expect(run.opened).toEqual(["to finish"]);
});

test("several are said together, kept once all are", async () => {
  const run = left(["a", "b"]);
  run.sent("a");
  await run.answer("a", isNew);
  expect(words()).toEqual(["Saving the photos"]);
  run.sent("b");
  await run.answer("b", isNew);
  expect(words().slice(1)).toEqual([
    "Reading the labels",
    "2 kept in To finish",
  ]);
});

test("one it was sure of went in, with Undo", async () => {
  const run = left(["a"]);
  run.sent("a");
  await run.answer("a", {
    kind: "added",
    onboardingId: "ob",
    itemId: "i",
    itemType: "WINE",
    name: "Night Heron",
    cellarItemId: "ci",
  });
  expect(words().at(-1)).toBe("Added Night Heron");
  said.at(-1)?.options.undo?.();
  await new Promise((resolve) => setTimeout(resolve));
  expect(run.queue.snapshot().rows[0]?.status).toBe("undone");
});

test("one that wasn't sent says so, and never that it was kept", async () => {
  const run = left(["a"]);
  await run.answer("a", { kind: "failed", reason: "no" });
  expect(words()).toEqual(["Saving the photo", "1 photo not sent"]);
  expect(said[1]?.options.tone).toBe("error");
});

test("a stopped run is sent again from the toast", async () => {
  const run = left(["a"]);
  await run.answer("a", { kind: "stop", title: "Daily limit", detail: "x" });
  expect(words().at(-1)).toBe("1 photo wasn’t read");
  // R-590: else the toast closes over the words that follow.
  expect(said.at(-1)?.options.keepOnAction).toBe(true);
  said.at(-1)?.options.undo?.();
  expect(words().at(-1)).toBe("Saving the photo");
  run.sent("a");
  await run.answer("a", isNew);
  expect(words().at(-1)).toBe("Kept in To finish");
});

test("shown again, the run says it itself; settled, there is nothing to say", async () => {
  const run = left(["a"]);
  run.stop();
  expect(gone).toEqual([`left-run-${run.queue.id}`]);
  run.sent("a");
  await run.answer("a", isNew);
  expect(words()).toEqual(["Saving the photo"]);
  watchLeftRun(run.queue, { openToFinish: () => {}, refresh: () => {} });
  expect(words()).toEqual(["Saving the photo"]);
});
