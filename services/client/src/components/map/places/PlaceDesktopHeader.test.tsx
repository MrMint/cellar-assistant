/**
 * F-168 (F-128, FR-10): the place page's desktop Back and More are the item
 * page's controls: "‹ Map" and "··· More", worded, 44 tall, with the 1 px
 * edge-2 outline (3:1), in ItemAppBar's HEADER_CONTROL. Not a ghost Back
 * and a bare More disc.
 */
import { mock } from "bun:test";
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import type { ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";

mock.module("@/components/shell/DesktopHeader", () => ({
  DesktopHeaderContent: ({
    back,
    title,
    actions,
  }: {
    back?: ReactNode;
    title: ReactNode;
    actions?: ReactNode;
  }) => (
    <header>
      <div data-part="back">{back}</div>
      {title}
      <div data-part="actions">{actions}</div>
    </header>
  ),
}));
mock.module("@/components/shell/scrolled-past", () => ({
  useScrolledPast: () => false,
}));
mock.module("@/components/app/useNavigate", () => ({
  useNavigate: () => ({ back: () => {}, push: () => {}, replace: () => {} }),
}));

const { PlaceDesktopHeader } = await import("./PlaceDesktopHeader");
const { HEADER_CONTROL } = await import("@/components/item/ItemAppBar");

const markup = renderToStaticMarkup(
  <PlaceDesktopHeader
    name="Lost Lake"
    backHref="/map"
    backLabel="Map"
    overflow={[{ label: "Share", onSelect: () => {} }]}
    overflowLabel="More for Lost Lake"
  />,
);

const part = (name: string) =>
  new RegExp(`<div data-part="${name}">(.*?)</div>`).exec(markup)?.[1] ?? "";
const classesOf = (html: string) =>
  (/^<(?:a|button)\b[^>]*class="([^"]*)"/.exec(html)?.[1] ?? "").split(/\s+/);
/** Drops tags until none are left, so a tag split by another cannot survive. */
const stripTags = (html: string): string => {
  let out = html;
  for (let prev = ""; prev !== out; ) {
    prev = out;
    out = out.replace(/<[^>]*>/g, "");
  }
  return out;
};
const words = (html: string) => stripTags(html).trim();
const control = HEADER_CONTROL.split(/\s+/);

describe("the place page's desktop Back and More (F-168)", () => {
  test("Back is the worded, outlined header pill and says where it goes", () => {
    const back = part("back");
    assert.equal(words(back), "Map");
    assert.match(back, /aria-label="Back to Map"/);
    assert.match(back, /href="\/map"/);
    const cls = classesOf(back);
    for (const c of control) assert.ok(cls.includes(c), `Back lacks ${c}`);
  });

  test("More is the item page's worded More, named for the place", () => {
    const more = part("actions");
    assert.equal(words(more), "More");
    assert.match(more, /aria-label="More for Lost Lake"/);
    const cls = classesOf(more);
    for (const c of control) assert.ok(cls.includes(c), `More lacks ${c}`);
    assert.ok(!cls.includes("rounded-full"), "More is a bare disc");
  });
});
