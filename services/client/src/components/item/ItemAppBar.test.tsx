/**
 * F-128 (W-b-16, FR-10): the desktop headers' Back and More are one control
 * style. Back is a chevron and its word ("‹ Back", as the place page's
 * "‹ Map"), More is "··· More"; both are worded, 44 tall, and carry the
 * secondary's 1 px edge-2 outline (3:1). A glyph is never a control's only
 * label (design § 3.4), so neither is a bare disc.
 */
import { mock } from "bun:test";
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { renderToStaticMarkup } from "react-dom/server";

mock.module("@/components/app/useNavigate", () => ({
  useNavigate: () => ({ back: () => {}, push: () => {}, replace: () => {} }),
}));

const { ItemDesktopBack, ItemMoreButton } = await import("./ItemAppBar");

const classesOf = (markup: string): string[] =>
  (/^<(?:button|a)\b[^>]*class="([^"]*)"/.exec(markup)?.[1] ?? "").split(/\s+/);
/** Drops tags until none are left, so a tag split by another cannot survive. */
const stripTags = (html: string): string => {
  let out = html;
  for (let prev = ""; prev !== out; ) {
    prev = out;
    out = out.replace(/<[^>]*>/g, "");
  }
  return out;
};
const visibleText = (markup: string) =>
  stripTags(markup.replace(/<span class="sr-only">.*?<\/span>/g, "")).trim();

const back = renderToStaticMarkup(
  <ItemDesktopBack parent="/cellars/home" label="Back to Home Cellar" />,
);
const more = renderToStaticMarkup(<ItemMoreButton />);

describe("the item page's desktop Back and More (F-128)", () => {
  test("Back shows its word beside the chevron and names where it goes", () => {
    assert.equal(visibleText(back), "Back");
    assert.match(back, /aria-label="Back to Home Cellar"/);
  });

  test("Back and More share one outlined, worded, 44-tall style", () => {
    for (const [name, markup] of [
      ["Back", back],
      ["More", more],
    ] as const) {
      const cls = classesOf(markup);
      assert.ok(cls.includes("border-edge-2"), `${name}: no 3:1 outline`);
      assert.ok(cls.includes("h-11"), `${name}: not 44 tall`);
      assert.ok(cls.includes("t-head"), `${name}: not the header word`);
      assert.ok(cls.includes("rounded-md"), `${name}: not the pill`);
      assert.ok(!cls.includes("rounded-full"), `${name}: a bare disc`);
    }
    assert.equal(visibleText(more), "More");
  });
});
