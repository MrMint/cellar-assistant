/**
 * F-19 (C-add-7): one run per cellar. A drop for another cellar makes its
 * run the one shown, and the first run is not lost: it comes back when its
 * cellar is dropped into again, or when the shown one is done.
 */
import { afterEach, describe, expect, test } from "bun:test";
import type { CaptureDeps } from "./captures";
import { currentCaptures, endCaptures, startCaptures } from "./registry";

const photo = (name: string) => new File(["x"], name, { type: "image/jpeg" });

const deps: CaptureDeps = {
  capture: () => new Promise(() => {}),
  undo: async () => {},
};

afterEach(() => {
  for (let run = currentCaptures(); run !== null; run = currentCaptures()) {
    endCaptures(run);
  }
});

describe("startCaptures (one run per cellar)", () => {
  test("another cellar's drop keeps the first run", () => {
    const first = startCaptures([photo("a")], "c1", deps);
    const second = startCaptures([photo("b")], "c2", deps);
    expect(currentCaptures()).toBe(second);
    // Back to the first cellar: the same run, with its photo and the new one.
    const again = startCaptures([photo("c")], "c1", deps);
    expect(again).toBe(first);
    expect(again.snapshot().rows.map((row) => row.fileName)).toEqual([
      "a",
      "c",
    ]);
  });

  test("Done on the shown run brings the other cellar's run back", () => {
    const first = startCaptures([photo("a")], "c1", deps);
    const second = startCaptures([photo("b")], "c2", deps);
    endCaptures(second);
    expect(currentCaptures()).toBe(first);
    endCaptures(first);
    expect(currentCaptures()).toBeNull();
  });
});
