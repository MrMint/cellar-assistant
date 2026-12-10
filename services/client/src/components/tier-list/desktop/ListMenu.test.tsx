/**
 * F-164 (F-128, W-b-16, FR-10): the list page's desktop More is the same
 * control as the item and place pages': worded "··· More", 44 tall, with
 * the 1 px edge-2 outline (3:1), not a ghost disc with no boundary.
 */
import { mock } from "bun:test";
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { renderToStaticMarkup } from "react-dom/server";

mock.module("@/components/app/useNavigate", () => ({
  useNavigate: () => ({ back: () => {}, push: () => {}, replace: () => {} }),
}));

const { ListMenu } = await import("./ListMenu");

const markup = renderToStaticMarkup(
  <ListMenu
    mapHref="/map?list=l1"
    isOwner
    onDetails={() => {}}
    onDelete={() => {}}
  />,
);
const trigger =
  /<button\b[^>]*aria-label="More for this list"[^>]*>.*?<\/button>/.exec(
    markup,
  )?.[0] ?? "";
const classes = (/class="([^"]*)"/.exec(trigger)?.[1] ?? "").split(/\s+/);

describe("the list's desktop More (F-164)", () => {
  test("is outlined with the 3:1 edge, never a bare ghost", () => {
    assert.notEqual(trigger, "", "no More trigger");
    assert.ok(classes.includes("border"), "no outline");
    assert.ok(classes.includes("border-edge-2"), "outline is not edge-2");
  });

  test("matches the item page's More: worded, 44 tall, the header pill", () => {
    assert.equal(trigger.replace(/<[^>]+>/g, "").trim(), "More");
    assert.ok(classes.includes("h-11"));
    assert.ok(classes.includes("rounded-md"));
    assert.ok(!classes.includes("rounded-full"));
  });
});
