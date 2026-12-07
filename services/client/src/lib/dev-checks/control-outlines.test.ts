/**
 * Control outlines (A11Y-1, A11Y-2, A11Y-20, ITM-16, ITM-82), on source.
 *
 * KIT R8: a control's boundary is 1 px `edge-2`, never `edge`/`line` or
 * shadcn's `input` (a surface), which measured 1.0 to 1.9:1. On raised and sel
 * `edge-2` itself fails (dark 2.48 / 1.93, light sel 2.79), so KIT l.315
 * swaps in ink-3 there. globals.css does that once, by redefining
 * `--ca-edge-2` and `--ca-dash` inside every surface-2 / surface-3 class, so a
 * control on a raised row gets its 3:1 outline without the screen doing
 * anything. The contrast figures are in palette-contrast.test.ts.
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, test } from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { SwitchRow } from "@/components/ui/switch";

const read = (path: string) =>
  readFileSync(new URL(path, import.meta.url), "utf8");

const css = read("../../app/globals.css");

describe("the KIT l.315 substitution, in globals.css", () => {
  // Every Tailwind colour that paints a raised or sel surface.
  const raisedAliases = [
    ...css.matchAll(/--color-([\w-]+):\s*var\(--ca-surface-[23]\);/g),
  ].map((m) => m[1] ?? "");

  const rule = /\n((?:\.bg-[\w-]+,?\s*)+)\{([^}]*)\}/.exec(
    css.slice(css.indexOf("KIT l.315")),
  );

  test("the aliases were found (the parse is not vacuous)", () => {
    for (const name of ["raised", "sel", "surface-2", "surface-3"])
      assert.ok(raisedAliases.includes(name), `--color-${name} not found`);
  });

  test("one rule redefines edge-2 and dash as ink-3 inside raised surfaces", () => {
    assert.ok(rule, "no `.bg-… { --ca-edge-2: … }` rule after `KIT l.315`");
    const body = rule[2] ?? "";
    assert.match(body, /--ca-edge-2:\s*var\(--ca-ink-3\);/);
    assert.match(body, /--ca-dash:\s*var\(--ca-ink-3\);/);
  });

  test("every surface-2 / surface-3 class is in that rule", () => {
    const selectors = (rule?.[1] ?? "")
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean);
    for (const name of raisedAliases)
      assert.ok(
        selectors.includes(`.bg-${name}`),
        `.bg-${name} paints a raised surface but keeps the 2.48:1 edge-2`,
      );
  });
});

describe("the primitives draw controls with edge-2", () => {
  const sources = {
    FilterChip: read("../../components/app/FilterChip.tsx"),
    SegmentedControl: read("../../components/app/SegmentedControl.tsx"),
    buttonVariants: read("../../components/ui/button-variants.ts"),
    Switch: read("../../components/ui/switch.tsx"),
    RadioGroup: read("../../components/ui/radio-group.tsx"),
    toggleVariants: read("../../components/ui/toggle-variants.ts"),
  };

  test("no control outline is edge, line, border or input", () => {
    for (const [name, text] of Object.entries(sources))
      assert.doesNotMatch(
        text,
        /\bborder-(edge|line|border|input)(?![\w-])/,
        `${name} outlines a control in a token under 3:1`,
      );
  });

  test("each primitive's resting outline is edge-2", () => {
    for (const [name, text] of Object.entries(sources))
      assert.match(text, /border-edge-2\b/, name);
  });

  test("the outline and secondary buttons are edge-2", () => {
    const text = sources.buttonVariants;
    for (const variant of ["outline", "secondary"]) {
      const m = new RegExp(`\\b${variant}:\\s*"([^"]*)"`).exec(text);
      assert.match(m?.[1] ?? "", /\bborder border-edge-2\b/, variant);
    }
  });

  test("selected is sel with an ink outline (RA-16(1))", () => {
    assert.match(sources.FilterChip, /"border-ink bg-sel text-ink"/);
    assert.match(
      sources.SegmentedControl,
      /data-\[state=on\]:bg-sel data-\[state=on\]:text-ink data-\[state=on\]:inset-ring data-\[state=on\]:inset-ring-ink/,
    );
    assert.match(sources.toggleVariants, /data-\[state=on\]:border-ink\b/);
  });

  test("the segmented group is outlined edge-2 (A11Y-2)", () => {
    assert.match(sources.SegmentedControl, /rounded-md border border-edge-2/);
  });
});

describe("SwitchRow: the whole row is the label (A11Y-10)", () => {
  test("a label at least 44 high wraps the text and the switch", () => {
    const html = renderToStaticMarkup(
      createElement(SwitchRow, { label: "Sounds", description: "On tap" }),
    );
    const label =
      /<label[^>]*data-slot="switch-row"[^>]*>([\s\S]*)<\/label>/.exec(html);
    assert.ok(label, html);
    assert.match(label[0], /\bmin-h-11\b/);
    assert.match(label[1] ?? "", /Sounds/);
    assert.match(label[1] ?? "", /role="switch"/);
    assert.match(label[1] ?? "", /border-edge-2/);
  });
});
