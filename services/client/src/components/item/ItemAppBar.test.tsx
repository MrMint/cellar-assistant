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

describe("the phone item bar's Back matches AppBar's (F-69, WALK-A-4)", () => {
  test("Back sits at x = 4 and, on a bare hero, is outlined, not filled", async () => {
    mock.module("next/navigation", () => ({
      useRouter: () => ({ prefetch: () => {}, push: () => {}, back: () => {} }),
      usePathname: () => "/wines/1",
    }));
    const { ItemAppBar } = await import("./ItemAppBar");
    const html = renderToStaticMarkup(
      <ItemAppBar parent="/" itemName="Barolo" onMore={() => {}} bare />,
    );
    const tagOf = (slot: string) => {
      const at = html.indexOf(`data-slot="${slot}"`);
      assert.ok(at >= 0, slot);
      const start = html.lastIndexOf("<", at);
      return html.slice(start, html.indexOf(">", at));
    };
    const classes = (tag: string) =>
      (/class="([^"]*)"/.exec(tag)?.[1] ?? "").split(/\s+/);
    const step = (cls: string[], prefix: string) => {
      const hit = cls.find((c) => c.startsWith(prefix));
      return hit === undefined ? 0 : Number(hit.slice(prefix.length)) * 4;
    };
    // The page's 16 px gutter, less the bar's -mx-4, plus the header's own
    // left padding: where Back's 44 px circle starts.
    const bar = classes(tagOf("item-bar"));
    const header = classes(tagOf("app-bar"));
    const pad = Math.max(step(header, "px-"), step(header, "pl-"));
    assert.equal(16 - step(bar, "-mx-") + pad, 4, header.join(" "));
    // Bare: the disc keeps its 1 px ring and loses its fill.
    const bare = bar.filter((c) => c.startsWith("data-[bare]:"));
    assert.ok(
      bare.some((c) => c.endsWith(":bg-transparent")),
      bare.join(" "),
    );
    assert.ok(!bare.some((c) => c.endsWith(":bg-card")), bare.join(" "));
  });

  test("Back sits at y = 16, as AppBar's does (F-78, WALK-B-24)", async () => {
    const { ItemAppBar } = await import("./ItemAppBar");
    const html = renderToStaticMarkup(
      <ItemAppBar parent="/" itemName="Barolo" onMore={() => {}} bare />,
    );
    const tagOf = (slot: string) => {
      const at = html.indexOf(`data-slot="${slot}"`);
      assert.ok(at >= 0, slot);
      const start = html.lastIndexOf("<", at);
      return html.slice(start, html.indexOf(">", at));
    };
    const classes = (tag: string) =>
      (/class="([^"]*)"/.exec(tag)?.[1] ?? "").split(/\s+/);
    // The bar is lifted into the scroller's 16 px padding (-mt-4), as
    // AppBar's sticky bar is, which then pads pt-4: Back at y = 16.
    const bar = classes(tagOf("item-bar"));
    assert.ok(bar.includes("-mt-4"), bar.join(" "));
    const header = classes(tagOf("app-bar"));
    const top = header.find((c) =>
      /^pt-\[calc\(env\(safe-area-inset-top\)\+/.test(c),
    );
    assert.equal(
      top,
      "pt-[calc(env(safe-area-inset-top)+16px)]",
      header.join(" "),
    );
  });
});
