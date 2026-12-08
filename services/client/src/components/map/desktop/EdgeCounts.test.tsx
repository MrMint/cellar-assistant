/** H-17: the edge counts are buttons, so their outline is the kit's 3:1 edge-2. */
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { renderToStaticMarkup } from "react-dom/server";
import { EdgeCounts } from "./EdgeCounts";

describe("EdgeCounts", () => {
  test("each count is a button outlined in edge-2, never edge", () => {
    const html = renderToStaticMarkup(
      <EdgeCounts
        edges={{ left: 2, right: 0, up: 1, down: 0 }}
        onShow={() => {}}
      />,
    );
    const buttons = [...html.matchAll(/<button[^>]*class="([^"]*)"/g)].map(
      (m) => m[1] ?? "",
    );
    assert.equal(buttons.length, 2);
    for (const classes of buttons) {
      assert.match(classes, /\bborder-edge-2\b/);
      assert.doesNotMatch(classes, /\bborder-(edge|line|input)(?![\w-])/);
    }
  });
});
