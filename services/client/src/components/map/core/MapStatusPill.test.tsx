/**
 * F-29 (FR-8, Map board `too-many`): a filtered tile the server gave up on
 * makes the map say "zoom in" instead of drawing nothing, on the phone's
 * dock and on desktop's map.
 */
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { renderToStaticMarkup } from "react-dom/server";
import { MapStatusPill, TOO_MANY_WORDS } from "./MapStatusPill";

describe("the too-many notice (F-29)", () => {
  test("the pill says zoom in, as a status, with nothing to retry", () => {
    const html = renderToStaticMarkup(
      <MapStatusPill status="too-many" onRetry={() => undefined} />,
    );
    assert.match(html, /role="status"/);
    assert.match(html, /data-status="too-many"/);
    assert.ok(html.includes(TOO_MANY_WORDS));
    assert.ok(!html.includes("<button"));
    assert.equal(
      TOO_MANY_WORDS,
      "Too many places for this filter here: zoom in",
    );
  });
});
