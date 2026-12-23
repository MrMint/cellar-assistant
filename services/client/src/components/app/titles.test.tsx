/**
 * R-477, R-478 (LB40): a title or a big figure (22 px and up) is weight 300,
 * and it gets that from the `t-*` scale in `globals.css`, never by hand.
 */
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { describe, test } from "node:test";
import { fileURLToPath } from "node:url";

const SRC = fileURLToPath(new URL("../../", import.meta.url));
const css = readFileSync(`${SRC}app/globals.css`, "utf8");

const sources = readdirSync(SRC, { recursive: true, encoding: "utf8" }).filter(
  (path) =>
    /\.tsx?$/.test(path) &&
    !/\.test\.tsx?$/.test(path) &&
    // The recap's cards are pictures to share, with a scale of their own.
    !path.startsWith("components/recap/") &&
    // Vendored, and drawn by next/og, which reads no stylesheet.
    !path.startsWith("components/ui/") &&
    !path.endsWith("opengraph-image.tsx"),
);

/** Every string literal of the file that sets a class at a title's size. */
const titled = (path: string): string[] =>
  (
    readFileSync(`${SRC}${path}`, "utf8").match(/"[^"\n]*"|`[^`]*`/g) ?? []
  ).filter((text) =>
    /(?<![\w-])t-(?:title|large|screen|section|section-sm|score|display)(?![\w-])/.test(
      text,
    ),
  );

describe("titles and big figures are light (R-477, LB40)", () => {
  test("every t-* style of 20 px and up but the quote is 300 or thinner", () => {
    let seen = 0;
    for (const [, name, body] of css.matchAll(
      /@utility ((?:t|type)-[\w-]+) \{([^}]*)\}/g,
    )) {
      const size = Number(/font-size: (\d+)px/.exec(body ?? "")?.[1]);
      const weight = Number(/font-weight: (\d+)/.exec(body ?? "")?.[1]);
      if (size < 20 || name === "t-quote") continue;
      seen += 1;
      assert.ok(weight <= 300, `${name} is ${weight}`);
    }
    assert.ok(seen >= 7);
  });

  test("a Home section's head is t-section (R-478)", () => {
    const home = readFileSync(`${SRC}components/home/HomeLayout.tsx`, "utf8");
    assert.match(home, /<h2 id=\{id\} className="t-section /);
  });

  test("no file gives a title a weight of its own", () => {
    const own = sources.flatMap((path) =>
      titled(path)
        .filter((text) =>
          /(?<![\w-])font-(?:thin|light|normal|medium|semibold|bold)(?![\w-])/.test(
            text,
          ),
        )
        .map((text) => `${path}: ${text}`),
    );
    assert.deepEqual(own, [
      // The shared scale's own weight, said twice: harmless.
      'components/share/SharedNotFound.tsx: "t-title m-0 max-w-[420px] font-light text-ink"',
    ]);
  });

  test("no file sets a title's size by hand", () => {
    const own = sources.flatMap((path) =>
      (
        readFileSync(`${SRC}${path}`, "utf8").match(
          /(?<![\w-])text-(?:\[(?:2[2-9]|[3-9]\d)px\]|[2-9]xl)(?![\w-])/g,
        ) ?? []
      ).map((size) => `${path}: ${size}`),
    );
    assert.deepEqual(own.sort(), [
      // One line of status beside its controls, 26/30 on the board.
      "components/item/YourBottles.tsx: text-[26px]",
      // Figures larger than the scale has.
      "components/make/MakeMode.tsx: text-5xl",
      "components/tier-list/insights/InsightsSections.tsx: text-5xl",
    ]);
  });
});
