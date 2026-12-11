/**
 * The type scale has two readers too: the `@utility t-*` classes in
 * `globals.css`, and `typeScale` in `lib/tokens.ts` for code that cannot read
 * a class (canvas, share images). F-125 (FR-7) and F-152 add the desktop
 * section heads and the verdict numeral; every `t-*` must match in both.
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join, resolve } from "node:path";
import { describe, test } from "node:test";
import { fileURLToPath } from "node:url";
import { compile } from "tailwindcss";
import { typeScale } from "./tokens";

const CLIENT = fileURLToPath(new URL("../../", import.meta.url));
const CSS_PATH = join(CLIENT, "src/app/globals.css");
const css = readFileSync(CSS_PATH, "utf8");

function utilityBody(name: string): Map<string, string> {
  const m = new RegExp(`@utility ${name} \\{([^}]*)\\}`).exec(css);
  assert.ok(m, `@utility ${name} is defined`);
  const decls = new Map<string, string>();
  for (const d of (m[1] ?? "").matchAll(/([\w-]+)\s*:\s*([^;]+);/g))
    decls.set(d[1] ?? "", (d[2] ?? "").trim());
  return decls;
}

const definedTypeUtilities = [...css.matchAll(/@utility (t-[\w-]+) \{/g)].map(
  (m) => m[1] ?? "",
);

describe("typeScale mirrors the t-* utilities in globals.css", () => {
  test("every t-* utility has a typeScale entry, and no entry is stale", () => {
    assert.deepEqual(
      [...definedTypeUtilities].sort(),
      Object.keys(typeScale).sort(),
    );
  });

  test("each entry is the utility's size, line, weight and tracking", () => {
    for (const [name, t] of Object.entries(typeScale)) {
      const body = utilityBody(name);
      assert.equal(body.get("font-family"), "var(--font-sans)", name);
      assert.equal(body.get("font-size"), `${t.size}px`, name);
      assert.equal(body.get("line-height"), `${t.line}px`, name);
      assert.equal(body.get("font-weight"), String(t.weight), name);
      assert.equal(body.get("letter-spacing"), t.tracking, name);
      assert.equal(
        body.get("font-variant-numeric") === "tabular-nums lining-nums",
        t.tabular,
        `${name}: tabular`,
      );
    }
  });

  test("the desktop section heads and the verdict numeral (FR-7, F-152)", () => {
    assert.deepEqual(
      { ...typeScale["t-section"] },
      { size: 22, line: 26, weight: 300, tracking: "-0.01em", tabular: false },
    );
    assert.deepEqual(
      { ...typeScale["t-section-sm"] },
      { size: 20, line: 24, weight: 300, tracking: "-0.01em", tabular: false },
    );
    assert.deepEqual(
      { ...typeScale["t-display"] },
      { size: 64, line: 60, weight: 200, tracking: "-0.04em", tabular: true },
    );
  });
});

const require = createRequire(import.meta.url);

describe("the new utilities compile under the variants their callers use", () => {
  test("md:, arbitrary descendant and bare forms all produce a rule", async () => {
    const compiler = await compile(css, {
      base: dirname(CSS_PATH),
      loadStylesheet: async (id: string, base: string) => {
        const path = id.startsWith(".")
          ? resolve(base, id)
          : id === "tailwindcss"
            ? require.resolve("tailwindcss/index.css")
            : id === "tw-animate-css"
              ? join(CLIENT, "node_modules/tw-animate-css/dist/tw-animate.css")
              : require.resolve(id);
        return {
          path,
          base: dirname(path),
          content: readFileSync(path, "utf8"),
        };
      },
      loadModule: async (id: string) => {
        throw new Error(`globals.css loads no JS module (${id})`);
      },
    });
    const out = compiler.build([
      "t-section",
      "md:t-section",
      "md:t-section-sm",
      "md:[&_[data-slot=empty-title]]:t-section-sm",
      "[&_.t-score]:t-display",
    ]);
    assert.match(out, /\.t-section \{[^}]*font-size: 22px/);
    assert.match(out, /\.md\\:t-section \{[\s\S]*?font-size: 22px/);
    assert.match(out, /\.md\\:t-section-sm \{[\s\S]*?font-size: 20px/);
    assert.match(out, /empty-title[\s\S]*?font-size: 20px/);
    assert.match(out, /t-display[\s\S]*?font-size: 64px/);
  });
});
