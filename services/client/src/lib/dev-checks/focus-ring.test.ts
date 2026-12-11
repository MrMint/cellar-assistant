/**
 * F-1 (QACHECK-1): a focus ring that never paints.
 *
 * In Tailwind 4 `outline-none` sets `--tw-outline-style: none` as well as
 * `outline-style: none`, and `focus-visible:outline-2` sets
 * `outline-style: var(--tw-outline-style)`, so the ring keeps style `none`
 * and draws nothing. `outline-hidden` emits the same `--tw-outline-style:
 * none` in 4.3.5 (it only adds a forced-colors fallback), so it is no fix.
 * A class string that clears the outline and then draws a focus-visible ring
 * must set the style back with `focus-visible:outline-solid`.
 *
 * The first block proves that against Tailwind's own output, rendered into
 * happy-dom and focused. The second holds every class string in `FILES` to
 * the rule. `FILES` is the FOCUS stream's set; the later sweep widens it.
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname } from "node:path";
import { describe, test } from "node:test";
import { fileURLToPath } from "node:url";
import { GlobalRegistrator } from "@happy-dom/global-registrator";
import { compile } from "tailwindcss";
import { buttonVariants } from "@/components/ui/button-variants";

if (typeof document === "undefined")
  GlobalRegistrator.register({ url: "http://localhost/" });

const require = createRequire(import.meta.url);
const SRC = fileURLToPath(new URL("../../", import.meta.url));

/** The client's own files this check covers (relative to `src/`). */
export const FILES: readonly string[] = [
  "components/ui/button-variants.ts",
  "components/ui/switch.tsx",
  "components/app/Link.tsx",
  "components/app/FilterChip.tsx",
  "components/app/SegmentedControl.tsx",
  "components/app/SortChip.tsx",
  "components/app/AIDraftField.tsx",
  "components/app/Page.tsx",
  "components/app/parts/Scrubber.tsx",
  "components/app/parts/Chart.tsx",
  "components/app/parts/CountStrip.tsx",
  "components/app/parts/Heart.tsx",
  "components/drafts/ToFinishRow.tsx",
  "components/taste/profile/ProfileSections.tsx",
  "app/(authenticated)/cellars/(list)/DrinkSoonPanel.tsx",
  "components/user/MeHub.tsx",
  "components/home/HomeLayout.tsx",
  "components/shell/DesktopHeader.tsx",
  "components/item/parts/ItemTop.tsx",
  "components/map/desktop/MapPanel.tsx",
  "components/map/desktop/PlaceTable.tsx",
  "components/ranking/RankingsClient.tsx",
];

async function cssFor(classes: readonly string[]): Promise<string> {
  const tw = await compile(`@import "tailwindcss/utilities";`, {
    base: SRC,
    loadStylesheet: async () => {
      const path = require.resolve("tailwindcss/utilities.css");
      return { path, base: dirname(path), content: readFileSync(path, "utf8") };
    },
  });
  // happy-dom drops the rule after a bare `@layer name;` statement (it only
  // declares layer order, which a one-sheet render doesn't need).
  return tw.build([...classes]).replace(/^@layer [\w-]+;$/gm, "");
}

/** The computed `outline-style` of a focused button carrying `className`. */
async function focusedOutlineStyle(className: string): Promise<string> {
  const style = document.createElement("style");
  style.textContent = await cssFor(className.split(/\s+/).filter(Boolean));
  document.head.append(style);
  const button = document.createElement("button");
  button.className = className;
  document.body.append(button);
  try {
    button.focus();
    assert.ok(button.matches(":focus-visible"), "button is not focus-visible");
    return getComputedStyle(button).outlineStyle;
  } finally {
    button.remove();
    style.remove();
  }
}

describe("Tailwind 4 paints a focus ring only with its style set (F-1)", () => {
  test("outline-none + focus-visible:outline-2 paints nothing", async () => {
    assert.equal(
      await focusedOutlineStyle("outline-none focus-visible:outline-2"),
      "none",
    );
  });

  test("adding focus-visible:outline-solid paints it", async () => {
    assert.equal(
      await focusedOutlineStyle(
        "outline-none focus-visible:outline-2 focus-visible:outline-solid",
      ),
      "solid",
    );
  });

  test("outline-hidden clears the style the same way (no fix)", async () => {
    const css = await cssFor(["outline-hidden"]);
    assert.match(css, /\.outline-hidden\s*\{\s*--tw-outline-style:\s*none/);
  });

  test("a focused Button paints its ring", async () => {
    for (const variant of ["default", "outline", "quiet", "ghost"] as const)
      assert.equal(
        await focusedOutlineStyle(buttonVariants({ variant })),
        "solid",
        variant,
      );
  });
});

const LITERAL = /"([^"\n]*)"|`([^`]*)`|'([^'\n]*)'/g;
const tokens = (s: string) => s.split(/\s+/).filter(Boolean);

/** Class strings that clear the outline, draw a focus-visible ring, and never set its style. */
export function unpaintedRings(text: string): string[] {
  const out: string[] = [];
  for (const m of text.matchAll(LITERAL)) {
    const t = tokens(m[1] ?? m[2] ?? m[3] ?? "");
    const clears = t.some(
      (c) => c === "outline-none" || c === "outline-hidden",
    );
    const ring = t.some(
      (c) =>
        /^focus-visible:-?outline-/.test(c) &&
        c !== "focus-visible:outline-none",
    );
    if (clears && ring && !t.includes("focus-visible:outline-solid"))
      out.push(t.join(" "));
  }
  return out;
}

describe("every focus ring in the kit primitives sets its style (F-1)", () => {
  test("the rule catches the broken shape and passes the fixed one", () => {
    assert.equal(
      unpaintedRings(`"a outline-none focus-visible:outline-2"`).length,
      1,
    );
    assert.equal(
      unpaintedRings(
        `"a outline-none focus-visible:outline-2 focus-visible:outline-solid"`,
      ).length,
      0,
    );
    assert.equal(
      unpaintedRings(`"outline-none focus-visible:after:outline-2"`).length,
      0,
    );
  });

  for (const file of FILES)
    test(file, () => {
      const found = unpaintedRings(readFileSync(`${SRC}${file}`, "utf8"));
      assert.deepEqual(found, [], `${file}: add focus-visible:outline-solid`);
    });
});
