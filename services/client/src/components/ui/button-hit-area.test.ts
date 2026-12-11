/**
 * The small button sizes keep their drawn size and gain a transparent hit
 * area of at least 44 x 44 (touch audit 3; AGENTS.md "touch targets").
 */
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { cn } from "@/lib/utils";
import { buttonVariants } from "./button-variants";

/** px a Tailwind spacing step adds on each side (`-inset-2.5` → 10). */
const inset = (classes: string): number => {
  const m = classes.match(/after:-inset-(\d+(?:\.\d+)?)\b/);
  return m ? Number(m[1]) * 4 : 0;
};

describe("small button hit areas", () => {
  const cases = [
    ["sm", "h-9", 36],
    ["icon-sm", "size-9", 36],
    ["xs", "h-6", 24],
    ["icon-xs", "size-6", 24],
  ] as const;
  for (const [size, drawn, px] of cases) {
    test(`${size} draws at ${px} px and is tapped at 44`, () => {
      const classes = buttonVariants({ size });
      assert.match(classes, new RegExp(`\\b${drawn}\\b`));
      assert.match(classes, /\brelative\b/);
      assert.match(classes, /after:absolute/);
      assert.ok(px + 2 * inset(classes) >= 44, `${size}: ${classes}`);
    });
  }

  // F-74 (QACHECK-2): an absolutely positioned ::after is inset from the
  // padding box, so a 1 px border takes 2 px off the hit area. Measured on
  // the lane: `sm` outline 36 - 2 + 2 x 4 = 42. The box, less its border,
  // plus the inset on both sides, reaches 44 in every variant.
  const variants = [
    "default",
    "destructive",
    "outline",
    "secondary",
    "ghost",
    "quiet",
    "quiet-muted",
    "quiet-outline",
    "link",
  ] as const;
  for (const [size, , px] of cases) {
    for (const variant of variants) {
      test(`${variant} ${size}: the tapped box is 44 inside its border`, () => {
        const classes = cn(buttonVariants({ variant, size }));
        const border = /(?:^|\s)border(?:\s|$)/.test(classes) ? 1 : 0;
        const hit = px - 2 * border + 2 * inset(classes);
        assert.ok(hit >= 44, `${variant} ${size}: ${hit} px (${classes})`);
      });
    }
  }

  test("44 px sizes carry no pseudo-element", () => {
    assert.doesNotMatch(buttonVariants({ size: "default" }), /after:/);
    assert.doesNotMatch(buttonVariants({ size: "icon" }), /after:/);
  });

  test("a caller's own position and inset win", () => {
    const classes = cn(
      buttonVariants({
        size: "icon-sm",
        className: "absolute after:-inset-1.5",
      }),
    );
    assert.match(classes, /\babsolute\b/);
    assert.doesNotMatch(classes, /\brelative\b/);
    assert.match(classes, /after:-inset-1\.5/);
    assert.doesNotMatch(classes, /after:-inset-1(?!\.)/);
  });
});
