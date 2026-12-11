/**
 * F-69 (WALK-A-4): the capture header's Close sits where every pushed page's
 * Back does, its 44 px circle at x = 4 (AppBar: a 16 px gutter less -12),
 * not on the screen's edge.
 */
import { mock } from "bun:test";
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { renderToStaticMarkup } from "react-dom/server";

mock.module("@/components/app/useNavigate", () => ({
  useNavigate: () => ({ back: () => {}, push: () => {}, replace: () => {} }),
}));

const { CaptureClose, CaptureHeader } = await import("./CaptureChrome");

const classes = (tag: string) =>
  (/class="([^"]*)"/.exec(tag)?.[1] ?? "").split(/\s+/);
/** px a spacing class adds (`pl-3` → 12, `-ml-2` → -8); 0 when absent. */
const step = (cls: readonly string[], ...prefixes: string[]) => {
  for (const prefix of prefixes) {
    const hit = cls.find((c) => c.startsWith(prefix));
    if (hit !== undefined) {
      const px = Number(hit.slice(prefix.length)) * 4;
      return prefix.startsWith("-") ? -px : px;
    }
  }
  return 0;
};

describe("the capture header's Close (F-69)", () => {
  test("its circle starts at x = 4, as AppBar's Back does", () => {
    const html = renderToStaticMarkup(
      <CaptureHeader leading={<CaptureClose />} title="Add" />,
    );
    const row = classes(html.slice(0, html.indexOf(">")));
    const at = html.indexOf('aria-label="Close"');
    const close = classes(
      html.slice(html.lastIndexOf("<", at), html.indexOf(">", at)),
    );
    const x = step(row, "pl-", "px-") + step(close, "-ml-", "ml-");
    assert.equal(x, 4, `${row.join(" ")} | ${close.join(" ")}`);
  });
});
