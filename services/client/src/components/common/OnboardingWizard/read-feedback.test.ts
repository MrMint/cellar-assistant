/**
 * F-31 (C-4, AGENTS.md § Feedback): feedback answers a touch, never data
 * arriving. The effects that put a read on the strip (an ask, a failed
 * photo, a New) run when the read returns, with nothing touched, so they
 * must not call `feedback()`; the strip entry appearing is the signal.
 */
import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const source = readFileSync(
  join(import.meta.dir, "ItemOnboarding.tsx"),
  "utf8",
);

const between = (from: string, to: string): string => {
  const start = source.indexOf(from);
  const end = source.indexOf(to, start);
  expect(start).toBeGreaterThan(-1);
  expect(end).toBeGreaterThan(start);
  return source.slice(start, end);
};

describe("a read arriving makes no sound or buzz (F-31)", () => {
  test("the ask / failed effect", () => {
    const effect = between(
      "const askedOnce = useRef(false);",
      "const newOnce = useRef(false);",
    );
    expect(effect).not.toMatch(/\bfeedback\(/);
  });

  test("the New / check effect", () => {
    const effect = between(
      "const newOnce = useRef(false);",
      "const trayButton",
    );
    expect(effect).not.toMatch(/\bfeedback\(/);
  });
});
