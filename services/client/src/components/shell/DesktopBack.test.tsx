/**
 * R-499 (LB39): from `md` every page's Back is one control, a 44 round
 * outline that says where it goes.
 */
import { mock } from "bun:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { describe, test } from "node:test";
import { fileURLToPath } from "node:url";
import { renderToStaticMarkup } from "react-dom/server";

mock.module("next/navigation", () => ({
  useRouter: () => ({ push: () => {}, replace: () => {}, prefetch: () => {} }),
  usePathname: () => "/",
  useSearchParams: () => new URLSearchParams(),
}));

const { DesktopBack } = await import("./DesktopBack");

describe("the desktop Back (R-499)", () => {
  test("a round, outlined link, 44 square, named for where it goes", () => {
    const html = renderToStaticMarkup(
      <DesktopBack href="/tier-lists" label="Back to Lists" />,
    );
    assert.match(html, /^<a\b[^>]*href="\/tier-lists"/);
    assert.match(html, /aria-label="Back to Lists"/);
    const cls = (/class="([^"]*)"/.exec(html)?.[1] ?? "").split(/\s+/);
    assert.ok(cls.includes("rounded-full"), cls.join(" "));
    assert.ok(cls.includes("border"), cls.join(" "));
    assert.ok(cls.includes("size-11"), cls.join(" "));
  });

  test("every page that puts a Back in the desktop header uses it", () => {
    const src = fileURLToPath(new URL("../../", import.meta.url));
    const others = readdirSync(src, { recursive: true, encoding: "utf8" })
      .filter((path) => /\.tsx$/.test(path) && !/\.test\.tsx$/.test(path))
      .filter((path) => {
        const text = readFileSync(`${src}${path}`, "utf8");
        return (
          text.includes("<DesktopHeaderContent") &&
          /\bback=\{/.test(text) &&
          !text.includes("<DesktopBack")
        );
      });
    assert.deepEqual(others, []);
  });
});
